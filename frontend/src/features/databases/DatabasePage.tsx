import {
  ArrowDownUp,
  CalendarDays,
  Columns3,
  Ellipsis,
  FileDown,
  List,
  ListFilter,
  Pencil,
  Plus,
  Search,
  SquareKanban,
  Table2,
  Trash2,
  X,
} from 'lucide-react'
import { Popover } from 'radix-ui'
import { useState, type ReactNode } from 'react'
import { useParams, useSearchParams } from 'react-router'

import { inputClass, Select } from '@/components/fields'
import { Button, Dialog, IconButton, Menu, Problem } from '@/components/ui'
import { TopBar } from '@/layouts/TopBar'
import type { Database, DatabaseView, FilterTest, Property } from '@/types'
import { cx } from '@/utils'

import { arrange, hasOptions, newProperty, newView, testsFor } from './logic'
import { PropertyDialog } from './PropertyDialog'
import { RecordDialog } from './RecordDialog'
import { useDatabase, useDatabaseActions } from './useDatabases'
import { BoardView, CalendarView, ListView, TableView } from './views'

const KINDS = {
  table: { label: 'Table', icon: Table2 },
  board: { label: 'Board', icon: SquareKanban },
  list: { label: 'List', icon: List },
  calendar: { label: 'Calendar', icon: CalendarDays },
}

export function DatabasePage() {
  const { databaseId = '' } = useParams()
  const { data, error, refetch } = useDatabase(databaseId)
  const crumbs = [{ label: 'Databases', to: '/databases' }]
  if (error)
    return (
      <>
        <TopBar crumbs={crumbs} />
        <Problem error={error} retry={() => void refetch()} />
      </>
    )
  if (!data) return <TopBar crumbs={crumbs} />
  return <Loaded key={data.id} database={data} />
}

function Loaded({ database }: { database: Database }) {
  const [params, setParams] = useSearchParams()
  const { design, remove, add } = useDatabaseActions(database.id)
  const [search, setSearch] = useState('')
  const [column, setColumn] = useState<Property | null>(null)
  const [naming, setNaming] = useState<'database' | 'view' | null>(null)
  const { views, properties } = database
  const view = views.find((v) => v.id === params.get('view')) ?? views[0]!
  const record = database.records.find((r) => r.id === params.get('record'))
  const setParam = (key: string, value: string | null) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )
  const open = (id: string | null) => setParam('record', id)
  const change = (next: Partial<DatabaseView>) =>
    design.mutate({ views: views.map((v) => (v.id === view.id ? { ...v, ...next } : v)) })
  const addView = (kind: DatabaseView['kind']) => {
    const made = newView(KINDS[kind].label, kind)
    if (kind === 'board')
      made.group_by = properties.find((p) => ['status', 'select'].includes(p.type))?.id ?? null
    if (kind === 'calendar') made.date_by = properties.find((p) => p.type === 'date')?.id ?? null
    design.mutate({ views: [...views, made] })
    setParam('view', made.id)
  }
  const create = (values = {}) => add.mutate({ values }, { onSuccess: (made) => open(made.id) })
  const rows = arrange(database, view, search)
  const visible = properties.filter((p) => !view.hidden.includes(p.id))
  const shared = { database, view, rows, properties: visible, open, create }

  return (
    <>
      <TopBar
        crumbs={[{ label: 'Databases', to: '/databases' }]}
        current={database.name}
        actions={
          <>
            <Button className="mr-1" onClick={() => create()}>
              <Plus size={14} /> New record
            </Button>
            <Menu
              align="end"
              trigger={<IconButton icon={Ellipsis} label="Database actions" tip={false} />}
              items={[
                { label: 'Rename', icon: Pencil, onSelect: () => setNaming('database') },
                {
                  label: 'Add a column',
                  icon: Columns3,
                  onSelect: () => setColumn(newProperty('')),
                },
                {
                  label: 'Export as CSV',
                  icon: FileDown,
                  onSelect: () => {
                    const link = document.createElement('a')
                    link.href = `/api/v1/databases/${database.id}/export.csv`
                    link.download = ''
                    link.click()
                  },
                },
                'separator',
                {
                  label: 'Move to trash',
                  icon: Trash2,
                  danger: true,
                  onSelect: () => remove.mutate(),
                },
              ]}
            />
          </>
        }
      />
      <div className="flex min-h-11 flex-wrap items-center gap-1 border-b border-line px-3 py-1.5">
        <div role="group" aria-label="Views" className="flex min-w-0 flex-1 flex-wrap gap-0.5">
          {views.map((v) => {
            const Icon = KINDS[v.kind].icon
            return (
              <button
                key={v.id}
                type="button"
                aria-pressed={v.id === view.id}
                onClick={() => setParam('view', v.id)}
                className={cx(
                  'flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px]',
                  v.id === view.id
                    ? 'bg-active font-medium'
                    : 'text-faint hover:bg-hover hover:text-ink',
                )}
              >
                <Icon size={14} strokeWidth={1.8} /> {v.name}
              </button>
            )
          })}
          <Menu
            trigger={<IconButton icon={Plus} label="Add a view" tip={false} />}
            items={(Object.keys(KINDS) as DatabaseView['kind'][]).map((kind) => ({
              label: KINDS[kind].label,
              icon: KINDS[kind].icon,
              onSelect: () => addView(kind),
            }))}
          />
        </div>
        <label className="flex h-7 items-center gap-1.5 rounded-md px-2 text-faint focus-within:bg-hover hover:bg-hover">
          <Search size={14} />
          <input
            type="search"
            aria-label="Search this database"
            placeholder="Search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-28 bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
          />
        </label>
        <FilterButton view={view} database={database} onChange={change} />
        <SortButton view={view} database={database} onChange={change} />
        <Options view={view} database={database} onChange={change} />
        <Menu
          align="end"
          trigger={<IconButton icon={Ellipsis} label="View actions" tip={false} />}
          items={[
            { label: 'Rename this view', icon: Pencil, onSelect: () => setNaming('view') },
            ...(views.length > 1
              ? [
                  {
                    label: 'Remove this view',
                    icon: Trash2,
                    onSelect: () => design.mutate({ views: views.filter((v) => v.id !== view.id) }),
                  },
                ]
              : []),
          ]}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {view.kind === 'table' && (
          <TableView
            {...shared}
            onColumn={setColumn}
            onSort={(by, descending) => change({ sorts: [{ by, descending }] })}
            onHide={(id) => change({ hidden: [...view.hidden, id] })}
          />
        )}
        {view.kind === 'board' && <BoardView {...shared} />}
        {view.kind === 'list' && <ListView {...shared} />}
        {view.kind === 'calendar' && <CalendarView {...shared} />}
        {rows.length === 0 && database.records.length > 0 && view.kind !== 'calendar' && (
          <p className="px-5 py-4 text-[13px] text-soft">
            No record fits this {search ? 'search' : 'filter'}.
          </p>
        )}
      </div>
      {record && <RecordDialog database={database} record={record} onClose={() => open(null)} />}
      {column && (
        <PropertyDialog
          key={column.id}
          database={database}
          start={column}
          onClose={() => setColumn(null)}
        />
      )}
      {naming && (
        <NameDialog
          title={naming === 'view' ? 'Rename view' : 'Rename database'}
          start={naming === 'view' ? view.name : database.name}
          onSave={(name) => (naming === 'view' ? change({ name }) : design.mutate({ name }))}
          onClose={() => setNaming(null)}
        />
      )}
    </>
  )
}

function NameDialog({
  title,
  start,
  onSave,
  onClose,
}: {
  title: string
  start: string
  onSave: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(start)
  return (
    <Dialog open title={title} onClose={onClose}>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          onSave(name.trim())
          onClose()
        }}
      >
        <input
          aria-label="Name"
          required
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={cx(inputClass, 'min-w-0 flex-1')}
        />
        <Button type="submit" variant="primary">
          Save
        </Button>
      </form>
    </Dialog>
  )
}

type Settings = {
  view: DatabaseView
  database: Database
  onChange: (next: Partial<DatabaseView>) => void
}

function Panel({
  icon: Icon,
  label,
  count,
  children,
}: {
  icon: typeof ListFilter
  label: string
  count?: number
  children: ReactNode
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        className={cx(
          'flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] hover:bg-hover',
          count ? 'text-accent' : 'text-faint',
        )}
      >
        <Icon size={14} strokeWidth={1.8} /> {label}
        {!!count && <span className="tabular-nums">{count}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={4}
          aria-label={label}
          className="animate-pop z-30 max-h-[70vh] max-w-[calc(100vw-24px)] min-w-64 space-y-2 overflow-y-auto rounded-lg bg-raised p-3 text-[13px] shadow-pop outline-none"
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

const columnsOf = (database: Database) => [
  {
    id: 'title',
    name: database.title_name,
    type: 'text',
    options: [],
    target: null,
  } satisfies Property,
  ...database.properties,
]

function FilterButton({ view, database, onChange }: Settings) {
  const columns = columnsOf(database)
  const { filters } = view
  const set = (n: number, change: Partial<(typeof filters)[number]>) =>
    onChange({ filters: filters.map((f, i) => (i === n ? { ...f, ...change } : f)) })
  const firstTest = (p: Property) => Object.keys(testsFor(p.type))[0] as FilterTest
  return (
    <Panel icon={ListFilter} label="Filter" count={filters.length}>
      {filters.length === 0 && <p className="text-faint">Every record is shown.</p>}
      {filters.map((filter, n) => {
        const property = columns.find((c) => c.id === filter.by)
        if (!property) return null
        const needsValue = !['empty', 'not_empty'].includes(filter.test)
        return (
          <div key={n} className="flex items-center gap-1.5">
            <Select
              boxed
              aria-label={`Column of filter ${n + 1}`}
              value={filter.by}
              onChange={(e) => {
                const next = columns.find((c) => c.id === e.target.value)!
                set(n, { by: next.id, test: firstTest(next), value: null })
              }}
            >
              {columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Select
              boxed
              aria-label={`Test of filter ${n + 1}`}
              value={filter.test}
              onChange={(e) => set(n, { test: e.target.value as FilterTest })}
            >
              {Object.entries(testsFor(property.type)).map(([test, text]) => (
                <option key={test} value={test}>
                  {text}
                </option>
              ))}
            </Select>
            {needsValue &&
              (hasOptions(property.type) ? (
                <Select
                  boxed
                  aria-label={`Value of filter ${n + 1}`}
                  value={String(filter.value ?? '')}
                  onChange={(e) => set(n, { value: e.target.value || null })}
                >
                  <option value="">choose…</option>
                  {property.options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              ) : (
                <input
                  aria-label={`Value of filter ${n + 1}`}
                  type={['number', 'date'].includes(property.type) ? property.type : 'text'}
                  step="any"
                  defaultValue={String(filter.value ?? '')}
                  onBlur={(e) => {
                    const text = e.target.value
                    const value = !text ? null : property.type === 'number' ? Number(text) : text
                    if (value !== filter.value) set(n, { value })
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  className={cx(inputClass, 'w-32')}
                />
              ))}
            <IconButton
              icon={X}
              label="Remove this filter"
              onClick={() => onChange({ filters: filters.filter((_, i) => i !== n) })}
            />
          </div>
        )
      })}
      <Button
        onClick={() =>
          onChange({ filters: [...filters, { by: 'title', test: 'contains', value: null }] })
        }
      >
        <Plus size={13} /> Add a filter
      </Button>
    </Panel>
  )
}

function SortButton({ view, database, onChange }: Settings) {
  const columns = columnsOf(database)
  const { sorts } = view
  const set = (n: number, change: Partial<(typeof sorts)[number]>) =>
    onChange({ sorts: sorts.map((s, i) => (i === n ? { ...s, ...change } : s)) })
  const unused = columns.find((c) => !sorts.some((s) => s.by === c.id))
  return (
    <Panel icon={ArrowDownUp} label="Sort" count={sorts.length}>
      {sorts.length === 0 && <p className="text-faint">In your own order.</p>}
      {sorts.map((sort, n) => (
        <div key={sort.by} className="flex items-center gap-1.5">
          <Select
            boxed
            aria-label={`Column of sort ${n + 1}`}
            value={sort.by}
            onChange={(e) => set(n, { by: e.target.value })}
          >
            {columns
              .filter((c) => c.id === sort.by || !sorts.some((s) => s.by === c.id))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </Select>
          <Select
            boxed
            aria-label={`Direction of sort ${n + 1}`}
            value={sort.descending ? 'down' : 'up'}
            onChange={(e) => set(n, { descending: e.target.value === 'down' })}
          >
            <option value="up">ascending</option>
            <option value="down">descending</option>
          </Select>
          <IconButton
            icon={X}
            label="Remove this sort"
            onClick={() => onChange({ sorts: sorts.filter((_, i) => i !== n) })}
          />
        </div>
      ))}
      {unused && sorts.length < 5 && (
        <Button
          onClick={() => onChange({ sorts: [...sorts, { by: unused.id, descending: false }] })}
        >
          <Plus size={13} /> Add a sort
        </Button>
      )}
    </Panel>
  )
}

/** What a view shows, and what a board or calendar is arranged by. */
function Options({ view, database, onChange }: Settings) {
  const { properties } = database
  const pick = (types: string[], key: 'group_by' | 'date_by', text: string) => (
    <label className="flex items-center justify-between gap-3">
      <span>{text}</span>
      <Select
        boxed
        value={view[key] ?? ''}
        onChange={(e) => onChange({ [key]: e.target.value || null })}
      >
        <option value="">choose…</option>
        {properties
          .filter((p) => types.includes(p.type))
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
      </Select>
    </label>
  )
  return (
    <Panel icon={Columns3} label="Columns" count={view.hidden.length || undefined}>
      {view.kind === 'board' && pick(['status', 'select'], 'group_by', 'Group by')}
      {view.kind === 'calendar' && pick(['date'], 'date_by', 'Show on')}
      {properties.length === 0 && <p className="text-faint">There are no other columns.</p>}
      {properties.map((p) => (
        <label key={p.id} className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={!view.hidden.includes(p.id)}
            onChange={(e) =>
              onChange({
                hidden: e.target.checked
                  ? view.hidden.filter((h) => h !== p.id)
                  : [...view.hidden, p.id],
              })
            }
          />
          {p.name}
        </label>
      ))}
    </Panel>
  )
}
