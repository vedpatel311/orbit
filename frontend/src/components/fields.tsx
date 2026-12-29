import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react'

import { cx } from '@/utils'
import { REPEATS, repeatLabel } from '@/utils/dates'

export const inputClass =
  'h-8 rounded-md border border-line bg-bg px-2.5 text-[13px] outline-none focus:border-accent placeholder:text-faint'

/**
 * Text that saves itself: shortly after typing stops, on blur, and when it leaves the
 * screen. Newer text from elsewhere is taken over only while nothing is unsaved.
 */
function useSelfSaving(value: string, save: (text: string) => void) {
  const [draft, setDraft] = useState<string | null>(null)
  const latest = useRef({ draft, save })
  useEffect(() => {
    latest.current = { draft, save }
  })
  const commit = useCallback(() => {
    const { draft, save } = latest.current
    if (draft === null) return
    latest.current.draft = null
    save(draft)
    setDraft(null)
  }, [])
  useEffect(() => {
    if (draft === null) return
    const timer = setTimeout(commit, 800)
    return () => clearTimeout(timer)
  }, [draft, commit])
  useEffect(() => commit, [commit])
  return { text: draft ?? value, setDraft, commit }
}

type SelfSavingProps = {
  value: string
  onSave: (text: string) => void
  label: string
  placeholder?: string
  className?: string
  /** Enter saves instead of adding a line, and empty text is never saved. */
  singleLine?: boolean
}

export function TextArea({
  value,
  onSave,
  label,
  placeholder,
  className,
  singleLine,
}: SelfSavingProps) {
  const field = useSelfSaving(value, (text) => {
    const next = singleLine ? text.trim() : text
    if (next !== value && (next || !singleLine)) onSave(next)
  })
  return (
    <textarea
      aria-label={label}
      rows={1}
      placeholder={placeholder}
      value={field.text}
      onChange={(e) =>
        field.setDraft(singleLine ? e.target.value.replace(/\n/g, ' ') : e.target.value)
      }
      onBlur={field.commit}
      onKeyDown={(e) => {
        if (singleLine && e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
      className={cx(
        'field-sizing-content w-full resize-none bg-transparent outline-none placeholder:text-faint',
        className,
      )}
    />
  )
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cx(inputClass, 'max-w-56 pr-1', className)} {...props} />
}

export function RepeatSelect({
  value,
  onChange,
  label = 'Repeat',
}: {
  value: string | null
  onChange: (rule: string | null) => void
  label?: string
}) {
  const known = (value ?? '') in REPEATS
  return (
    <Select
      aria-label={label}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
    >
      {Object.entries(REPEATS).map(([rule, text]) => (
        <option key={rule} value={rule}>
          {text}
        </option>
      ))}
      {!known && <option value={value!}>{repeatLabel(value)}</option>}
    </Select>
  )
}

export function Tabs<K extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: K
  options: Record<K, string>
  onChange: (value: K) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-0.5">
      {(Object.entries(options) as [K, string][]).map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={cx(
            'h-7 rounded-md px-2.5 text-[13px] transition-colors',
            value === key ? 'bg-active font-medium' : 'text-soft hover:bg-hover',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

export function Progress({ value, label }: { value: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(value * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1 w-full overflow-hidden rounded-full bg-active"
    >
      <div className="h-full rounded-full bg-accent" style={{ width: `${value * 100}%` }} />
    </div>
  )
}
