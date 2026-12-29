import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Maximize2,
  Pencil,
  Plus,
} from 'lucide-react'
import { useState } from 'react'

import { Button, Empty, IconButton, Menu } from '@/components/ui'
import { usePreferences } from '@/features/settings/usePreferences'
import type {
  Database,
  DatabaseRecord,
  DatabaseView,
  Property,
  PropertyOption,
  PropertyValue,
} from '@/types'
import { cx } from '@/utils'
import { addDays, fromIso, startOfWeek, today, toIso } from '@/utils/dates'

import { newProperty } from './logic'
import { useDatabaseActions } from './useDatabases'
import { Shown, ValueField } from './Value'

type Props = {
  database: Database
  view: DatabaseView
  rows: DatabaseRecord[]
  /** The columns that this view shows. */
  properties: Property[]
  open: (id: string) => void
  create: (values?: Record<string, PropertyValue>) => void
}

/** Long databases are drawn in parts, so they open quickly. */
const PART = 200

function useParts<T>(rows: T[]) {
  const [parts, setParts] = useState(1)
  const shown = rows.slice(0, parts * PART)
  const left = rows.length - shown.length
  const more = left > 0 && (
    <div className="p-3">
      <Button onClick={() => setParts(parts + 1)}>Show {Math.min(left, PART)} more</Button>
    </div>
  )
  return { shown, more }
}

const nameOf = (record: DatabaseRecord) => record.title || 'Untitled'

export function TableView({
  database,
  rows,
  properties,
  open,
  onColumn,
  onSort,
  onHide,
}: Props & {
  onColumn: (property: Property) => void
  onSort: (by: string, descending: boolean) => void
  onHide: (id: string) => void
}) {
  const { change, add } = useDatabaseActions(database.id)
  const { shown, more } = useParts(rows)
  const [title, setTitle] = useState('')
  const sorting = (id: string) => [
    { label: 'Sort ascending', icon: ArrowUp, onSelect: () => onSort(id, false) },
    { label: 'Sort descending', icon: ArrowDown, onSelect: () => onSort(id, true) },
  ]
  const head = 'h-8 border-b border-line text-left font-normal'
  const headButton =
    'h-7 w-full truncate rounded-md px-2 text-left text-xs text-faint hover:bg-hover hover:text-ink'
  return (
    <>
      <table className="w-max min-w-full table-fixed border-collapse text-[13px]">
        <colgroup>
          <col className="w-64" />
          {properties.map((p) => (
            <col key={p.id} className={p.type === 'checkbox' ? 'w-28' : 'w-44'} />
          ))}
          <col />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className={cx(head, 'pl-3')}>
              <Menu
                trigger={
                  <button type="button" className={headButton}>
                    {database.title_name}
                  </button>
                }
                items={sorting('title')}
              />
            </th>
            {properties.map((p) => (
              <th key={p.id} scope="col" className={head}>
                <Menu
                  trigger={
                    <button type="button" className={headButton}>
                      {p.name}
                    </button>
                  }
                  items={[
                    { label: 'Change column', icon: Pencil, onSelect: () => onColumn(p) },
                    ...sorting(p.id),
                    { label: 'Hide in this view', icon: EyeOff, onSelect: () => onHide(p.id) },
                  ]}
                />
              </th>
            ))}
            <th scope="col" className={head}>
              <IconButton
                icon={Plus}
                label="Add a column"
                onClick={() => onColumn(newProperty(''))}
              />
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id} className="group/row border-b border-line">
              <th scope="row" className="pl-3 font-medium">
                <span className="flex items-center">
                  <TitleCell
                    record={r}
                    label={database.title_name}
                    onSave={(next) => change.mutate({ record: r.id, title: next })}
                  />
                  <IconButton
                    icon={Maximize2}
                    label={`Open ${nameOf(r)}`}
                    tip={false}
                    className="opacity-0 group-hover/row:opacity-100 focus:opacity-100"
                    onClick={() => open(r.id)}
                  />
                </span>
              </th>
              {properties.map((p) => (
                <td key={p.id} className="overflow-hidden">
                  <ValueField
                    property={p}
                    value={r.values[p.id]}
                    linked={database.linked}
                    label={`${p.name} of ${nameOf(r)}`}
                    onSave={(value) => change.mutate({ record: r.id, values: { [p.id]: value } })}
                  />
                </td>
              ))}
              <td />
            </tr>
          ))}
        </tbody>
      </table>
      {more}
      <form
        className="flex h-9 items-center gap-2 px-5 text-faint focus-within:text-ink"
        onSubmit={(e) => {
          e.preventDefault()
          if (!title.trim()) return
          add.mutate({ title: title.trim() })
          setTitle('')
        }}
      >
        <Plus size={14} />
        <input
          aria-label="Add a record"
          placeholder="Add a record"
          maxLength={500}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint"
        />
      </form>
    </>
  )
}

function TitleCell({
  record,
  label,
  onSave,
}: {
  record: DatabaseRecord
  label: string
  onSave: (title: string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      aria-label={`${label} of ${nameOf(record)}`}
      placeholder="Untitled"
      maxLength={500}
      value={draft ?? record.title}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft.trim() !== record.title) onSave(draft.trim())
        setDraft(null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
        if (e.key === 'Escape') setDraft(null)
      }}
      className="h-8 min-w-0 flex-1 rounded-md bg-transparent px-2 outline-none placeholder:font-normal placeholder:text-faint hover:bg-hover focus:bg-hover"
    />
  )
}

export function ListView({ database, rows, properties, open }: Props) {
  const { shown, more } = useParts(rows)
  return (
    <>
      <ul>
        {shown.map((r) => (
          <li key={r.id} className="border-b border-line">
            <button
              type="button"
              onClick={() => open(r.id)}
              className="flex min-h-10 w-full items-center gap-4 px-5 py-1.5 text-left text-[13px] hover:bg-hover"
            >
              <span className="min-w-0 flex-1 truncate font-medium">{nameOf(r)}</span>
              {properties
                .filter((p) => r.values[p.id] !== undefined)
                .slice(0, 5)
                .map((p) => (
                  <span key={p.id} className="max-w-48 truncate text-soft">
                    <Shown property={p} value={r.values[p.id]} linked={database.linked} />
                  </span>
                ))}
            </button>
          </li>
        ))}
      </ul>
      {more}
    </>
  )
}

const usePointer = () =>
  useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

export function BoardView({ database, view, rows, properties, open, create }: Props) {
  const { change } = useDatabaseActions(database.id)
  const sensors = usePointer()
  const [dragged, setDragged] = useState<DatabaseRecord | null>(null)
  const group = database.properties.find((p) => p.id === view.group_by)
  if (!group)
    return (
      <Empty title="Choose what to group by">
        A board needs a column with choices or a status. Pick it under Columns.
      </Empty>
    )
  const known = new Set(group.options.map((o) => o.id))
  const inColumn = (option: PropertyOption | null) =>
    rows.filter((r) => {
      const value = r.values[group.id] as string | undefined
      return option ? value === option.id : !value || !known.has(value)
    })
  const columns = [...group.options, null]
  const shown = properties.filter((p) => p.id !== group.id)
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={(e) => setDragged(rows.find((r) => r.id === e.active.id) ?? null)}
      onDragCancel={() => setDragged(null)}
      onDragEnd={({ over }) => {
        setDragged(null)
        if (!dragged || !over) return
        const [kind, id] = String(over.id).split(':') as ['column' | 'card', string]
        const target = kind === 'card' ? rows.find((r) => r.id === id) : undefined
        const to = target ? (target.values[group.id] as string | undefined) : id
        const same = (dragged.values[group.id] ?? '') === (to ?? '')
        if (target?.id === dragged.id || (same && !target)) return
        change.mutate({
          record: dragged.id,
          ...(same ? {} : { values: { [group.id]: to || null } }),
          // An own order only shows while the view isn't sorted.
          ...(target && !view.sorts.length ? { before_id: target.id } : {}),
        })
      }}
    >
      <div className="flex min-h-full items-start gap-3 p-4">
        {columns.map((option) => {
          const cards = inColumn(option)
          if (!option && !cards.length) return null
          return (
            <BoardColumn
              key={option?.id ?? ''}
              option={option}
              title={option?.name ?? `No ${group.name.toLowerCase()}`}
              count={cards.length}
              onAdd={() => create(option ? { [group.id]: option.id } : {})}
            >
              {cards.slice(0, PART).map((r) => (
                <BoardCard key={r.id} id={r.id} faded={dragged?.id === r.id}>
                  <Card
                    record={r}
                    properties={shown}
                    linked={database.linked}
                    onOpen={() => open(r.id)}
                  />
                </BoardCard>
              ))}
              {cards.length > PART && (
                <p className="px-2 py-1 text-xs text-faint">{cards.length - PART} more</p>
              )}
            </BoardColumn>
          )
        })}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged && <Card record={dragged} properties={shown} linked={database.linked} />}
      </DragOverlay>
    </DndContext>
  )
}

function BoardColumn({
  option,
  title,
  count,
  onAdd,
  children,
}: {
  option: PropertyOption | null
  title: string
  count: number
  onAdd: () => void
  children: React.ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `column:${option?.id ?? ''}` })
  return (
    <section
      ref={setNodeRef}
      aria-label={title}
      className={cx(
        'flex min-h-40 w-64 shrink-0 flex-col gap-2 rounded-lg p-2',
        isOver ? 'bg-hover' : 'bg-side',
      )}
    >
      <h2 className="flex h-7 items-center gap-2 px-1.5 text-[13px] font-semibold">
        {option && <span data-color={option.color} className="size-2 rounded-full bg-tint" />}
        <span className="min-w-0 truncate">{title}</span>
        <span className="flex-1 font-normal text-faint tabular-nums">{count}</span>
        <IconButton icon={Plus} label={`Add to ${title}`} className="size-6" onClick={onAdd} />
      </h2>
      {children}
    </section>
  )
}

function BoardCard({
  id,
  faded,
  children,
}: {
  id: string
  faded: boolean
  children: React.ReactNode
}) {
  const drag = useDraggable({ id })
  const drop = useDroppable({ id: `card:${id}` })
  return (
    <div
      ref={(node) => {
        drag.setNodeRef(node)
        drop.setNodeRef(node)
      }}
      {...drag.listeners}
      className={cx(faded && 'opacity-40', drop.isOver && !faded && 'border-t-2 border-accent')}
    >
      {children}
    </div>
  )
}

function Card({
  record,
  properties,
  linked,
  onOpen,
}: {
  record: DatabaseRecord
  properties: Property[]
  linked: Record<string, string>
  onOpen?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full rounded-lg bg-raised p-3 text-left text-[13px] shadow-lift hover:shadow-pop"
    >
      <span className="font-medium break-words">{nameOf(record)}</span>
      {properties
        .filter((p) => record.values[p.id] !== undefined)
        .slice(0, 4)
        .map((p) => (
          <span key={p.id} className="mt-1 block truncate text-xs text-soft">
            {(p.type === 'date' || p.type === 'number') && (
              <span className="text-faint">{p.name} </span>
            )}
            <Shown property={p} value={record.values[p.id]} linked={linked} />
          </span>
        ))}
    </button>
  )
}

export function CalendarView({ database, view, rows, open, create }: Props) {
  const { change } = useDatabaseActions(database.id)
  const monday = usePreferences().data?.week_start !== 'sunday'
  const sensors = usePointer()
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const by = database.properties.find((p) => p.id === view.date_by)
  if (!by)
    return (
      <Empty title="Choose a date">
        A calendar needs a column with dates. Pick it under Columns.
      </Empty>
    )
  const step = (n: number) => {
    const [y, m] = month.split('-').map(Number)
    setMonth(toIso(new Date(y!, m! - 1 + n, 1)).slice(0, 7))
  }
  const first = startOfWeek(`${month}-01`, monday)
  const days = Array.from({ length: 42 }, (_, n) => addDays(first, n))
  const undated = rows.filter((r) => !r.values[by.id]).length
  return (
    <div className="flex h-full min-h-[640px] flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 px-3 text-[13px]">
        <span className="min-w-32 px-2 font-semibold">
          {fromIso(`${month}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        </span>
        <IconButton icon={ChevronLeft} label="Previous month" onClick={() => step(-1)} />
        <IconButton icon={ChevronRight} label="Next month" onClick={() => step(1)} />
        <Button onClick={() => setMonth(today().slice(0, 7))}>Today</Button>
        {undated > 0 && (
          <span className="ml-auto text-xs text-faint">
            {undated} without {by.name.toLowerCase()}
          </span>
        )}
      </div>
      <div className="grid grid-cols-7 border-y border-line text-xs text-faint">
        {days.slice(0, 7).map((d) => (
          <span key={d} className="px-2.5 py-1.5">
            {fromIso(d).toLocaleDateString(undefined, { weekday: 'short' })}
          </span>
        ))}
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragEnd={({ active, over }) => {
          const record = rows.find((r) => r.id === active.id)
          if (record && over && record.values[by.id] !== over.id)
            change.mutate({ record: record.id, values: { [by.id]: String(over.id) } })
        }}
      >
        <div className="grid flex-1 grid-cols-7 grid-rows-[repeat(6,minmax(92px,1fr))]">
          {days.map((day) => (
            <Day
              key={day}
              day={day}
              outside={!day.startsWith(month)}
              records={rows.filter((r) => r.values[by.id] === day)}
              onOpen={open}
              onAdd={() => create({ [by.id]: day })}
            />
          ))}
        </div>
      </DndContext>
    </div>
  )
}

function Day({
  day,
  outside,
  records,
  onOpen,
  onAdd,
}: {
  day: string
  outside: boolean
  records: DatabaseRecord[]
  onOpen: (id: string) => void
  onAdd: () => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: day })
  const [all, setAll] = useState(false)
  const shown = all ? records : records.slice(0, 3)
  const label = fromIso(day).toLocaleDateString(undefined, { dateStyle: 'full' })
  return (
    <div
      ref={setNodeRef}
      data-day={day}
      className={cx(
        'group/day min-w-0 overflow-y-auto border-b border-line p-1 not-nth-[7n]:border-r',
        outside && 'bg-side',
        isOver && 'bg-hover',
      )}
    >
      <div className="flex h-6 items-center justify-between">
        <span
          className={cx(
            'flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-medium tabular-nums',
            day === today() && 'bg-accent text-on-accent',
            outside && 'font-normal text-faint',
          )}
        >
          {Number(day.slice(8))}
        </span>
        <IconButton
          icon={Plus}
          label={`Add on ${label}`}
          tip={false}
          className="size-6 opacity-0 group-hover/day:opacity-100 focus:opacity-100"
          onClick={onAdd}
        />
      </div>
      {shown.map((r) => (
        <DayRecord key={r.id} record={r} onOpen={() => onOpen(r.id)} />
      ))}
      {records.length > shown.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="px-1.5 text-xs text-faint hover:text-ink"
        >
          {records.length - shown.length} more
        </button>
      )}
    </div>
  )
}

function DayRecord({ record, onOpen }: { record: DatabaseRecord; onOpen: () => void }) {
  const { setNodeRef, listeners, transform, isDragging } = useDraggable({ id: record.id })
  return (
    <button
      type="button"
      ref={setNodeRef}
      {...listeners}
      onClick={onOpen}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      className={cx(
        'tinted mb-px block h-5 w-full truncate rounded-[5px] px-1.5 text-left text-xs leading-5',
        isDragging && 'relative z-10 shadow-pop',
      )}
    >
      {nameOf(record)}
    </button>
  )
}
