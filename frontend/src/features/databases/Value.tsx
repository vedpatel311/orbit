import { useQuery } from '@tanstack/react-query'
import { Check, ExternalLink } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useState } from 'react'

import { inputClass } from '@/components/fields'
import { usePages } from '@/features/pages/usePages'
import { api } from '@/services/api'
import type { Property, PropertyOption, PropertyValue } from '@/types'
import { cx, pageTitle } from '@/utils'
import { fromIso } from '@/utils/dates'

const cell =
  'h-8 w-full min-w-0 rounded-md bg-transparent px-2 text-[13px] outline-none hover:bg-hover focus:bg-hover'

export const OptionChip = ({ option }: { option: PropertyOption }) => (
  <span
    data-color={option.color}
    className="tinted inline-block max-w-full truncate rounded-[5px] px-1.5 text-xs leading-5"
  >
    {option.name}
  </span>
)

/** A value as it is read on cards and in lists. Nothing for an empty one. */
export function Shown({
  property,
  value,
  linked,
}: {
  property: Property
  value: PropertyValue | undefined
  linked: Record<string, string>
}) {
  if (value === undefined || value === false) return null
  if (property.type === 'checkbox')
    return (
      <span className="inline-flex items-center gap-1">
        <Check size={12} /> {property.name}
      </span>
    )
  if (property.type === 'date') return <>{fromIso(String(value)).toLocaleDateString()}</>
  if (property.type === 'relation')
    return (
      <>
        {(value as string[])
          .map((id) => linked[id])
          .filter(Boolean)
          .join(', ')}
      </>
    )
  if (property.options.length) {
    const ids = Array.isArray(value) ? value : [value]
    return (
      <span className="inline-flex max-w-full flex-wrap gap-1">
        {property.options
          .filter((o) => ids.includes(o.id))
          .map((o) => (
            <OptionChip key={o.id} option={o} />
          ))}
      </span>
    )
  }
  return <>{typeof value === 'number' ? value.toLocaleString() : value}</>
}

type Props = {
  property: Property
  value: PropertyValue | undefined
  linked: Record<string, string>
  /** What the control is called, such as "Status of Acme". */
  label: string
  onSave: (value: PropertyValue | null) => void
}

/** A value that is changed where it stands. */
export function ValueField(props: Props) {
  const { property, value, label, onSave } = props
  switch (property.type) {
    case 'checkbox':
      return (
        <span className="flex h-8 items-center px-2">
          <input
            type="checkbox"
            aria-label={label}
            checked={value === true}
            onChange={(e) => onSave(e.target.checked)}
          />
        </span>
      )
    case 'date':
      return (
        <input
          type="date"
          aria-label={label}
          className={cx(
            cell,
            '[&::-webkit-calendar-picker-indicator]:opacity-0 hover:[&::-webkit-calendar-picker-indicator]:opacity-60 focus:[&::-webkit-calendar-picker-indicator]:opacity-60',
            !value && 'text-transparent hover:text-faint focus:text-ink',
          )}
          defaultValue={String(value ?? '')}
          key={String(value ?? '')}
          onBlur={(e) => e.target.value !== (value ?? '') && onSave(e.target.value || null)}
        />
      )
    case 'select':
    case 'status':
    case 'multi_select':
      return <Choices {...props} />
    case 'relation':
      return <Links {...props} />
    default:
      return <Typed {...props} />
  }
}

function Typed({ property, value, label, onSave }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const saved = value === undefined ? '' : String(value)
  const commit = () => {
    if (draft === null) return
    const text = draft.trim()
    setDraft(null)
    if (text === saved) return
    if (!text) return onSave(null)
    if (property.type !== 'number') {
      const bare = property.type === 'url' && !/^https?:\/\//i.test(text)
      return onSave(bare ? `https://${text}` : text)
    }
    const number = Number(text)
    if (Number.isFinite(number)) onSave(number)
  }
  const href =
    saved && (property.type === 'url' ? saved : property.type === 'email' && `mailto:${saved}`)
  return (
    <span className="group/value flex items-center">
      <input
        type={property.type === 'number' ? 'number' : 'text'}
        step="any"
        inputMode={property.type === 'email' ? 'email' : undefined}
        aria-label={label}
        maxLength={10_000}
        value={draft ?? saved}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
          if (e.key === 'Escape' && draft !== null) {
            e.stopPropagation()
            setDraft(null)
          }
        }}
        className={cx(cell, property.type === 'number' && 'tabular-nums')}
      />
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${saved}`}
          className="mr-1 rounded p-1 text-faint opacity-0 group-hover/value:opacity-100 hover:text-ink focus:opacity-100"
        >
          <ExternalLink size={13} />
        </a>
      )}
    </span>
  )
}

const panel = 'animate-pop z-50 w-60 rounded-lg bg-raised p-1 shadow-pop outline-none'
const choice =
  'flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] outline-none hover:bg-hover focus-visible:bg-hover'

function Choices({ property, value, linked, label, onSave }: Props) {
  const [open, setOpen] = useState(false)
  const several = property.type === 'multi_select'
  const chosen = Array.isArray(value) ? value : value === undefined ? [] : [String(value)]
  const pick = (id: string) => {
    const without = chosen.filter((c) => c !== id)
    const next = without.length < chosen.length ? without : several ? [...chosen, id] : [id]
    onSave(next.length ? (several ? next : next[0]!) : null)
    if (!several) setOpen(false)
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cx(cell, 'overflow-hidden text-left')}>
        <span className="sr-only">{label}: </span>
        <Shown property={property} value={value} linked={linked} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={4} className={panel}>
          <div className="max-h-72 overflow-y-auto">
            {property.options.length === 0 && (
              <p className="p-2 text-[13px] text-faint">
                No choices yet. Add some by changing the column.
              </p>
            )}
            {property.options.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={chosen.includes(o.id)}
                onClick={() => pick(o.id)}
                className={choice}
              >
                <span className="min-w-0 flex-1">
                  <OptionChip option={o} />
                </span>
                {chosen.includes(o.id) && <Check size={14} />}
              </button>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function Links({ property, value, linked, label, onSave }: Props) {
  const chosen = (value as string[] | undefined) ?? []
  return (
    <Popover.Root>
      <Popover.Trigger className={cx(cell, 'truncate text-left')}>
        <span className="sr-only">{label}: </span>
        <Shown property={property} value={value} linked={linked} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={4} className={panel}>
          <LinkPicker
            target={property.target ?? 'pages'}
            chosen={chosen}
            onChange={(ids) => onSave(ids.length ? ids : null)}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function LinkPicker({
  target,
  chosen,
  onChange,
}: {
  target: string
  chosen: string[]
  onChange: (ids: string[]) => void
}) {
  const [search, setSearch] = useState('')
  const inPages = target === 'pages'
  const pages = usePages().data
  const other = useQuery({
    queryKey: ['database', target],
    queryFn: () => api.database(target),
    enabled: !inPages,
  }).data
  const all = inPages
    ? (pages ?? []).map((p) => ({ id: p.id, title: pageTitle(p) }))
    : (other?.records ?? []).map((r) => ({ id: r.id, title: r.title || 'Untitled' }))
  const found = all
    .filter((x) => x.title.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => Number(chosen.includes(b.id)) - Number(chosen.includes(a.id)))
    .slice(0, 50)
  return (
    <>
      <input
        aria-label="Search what to link"
        placeholder={inPages ? 'Search pages' : `Search ${other?.name ?? ''}`}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className={cx(inputClass, 'mb-1 w-full')}
      />
      <div className="max-h-64 overflow-y-auto">
        {found.length === 0 && <p className="p-2 text-[13px] text-faint">Nothing found</p>}
        {found.map(({ id, title }) => (
          <button
            key={id}
            type="button"
            aria-pressed={chosen.includes(id)}
            onClick={() =>
              onChange(chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id])
            }
            className={choice}
          >
            <span className="min-w-0 flex-1 truncate">{title}</span>
            {chosen.includes(id) && <Check size={14} />}
          </button>
        ))}
      </div>
    </>
  )
}
