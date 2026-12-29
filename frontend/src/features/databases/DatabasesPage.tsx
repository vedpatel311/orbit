import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FileUp, LoaderCircle, Plus, Table2, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { inputClass } from '@/components/fields'
import { Button, Dialog, Empty, IconButton, Problem } from '@/components/ui'
import { useAiStatus } from '@/features/assistant/useAi'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { DatabaseDesign } from '@/types'
import { cx, timeAgo } from '@/utils'

import { newProperty } from './logic'
import { PropertyFields } from './PropertyForm'
import { useDatabases } from './useDatabases'

export function DatabasesPage() {
  const list = useDatabases()
  const client = useQueryClient()
  const navigate = useNavigate()
  const model = useAiStatus().data?.ready ?? false
  const toast = useUi((s) => s.toast)
  const [wish, setWish] = useState('')
  const [design, setDesign] = useState<DatabaseDesign | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const onError = (e: Error) => toast(e.message, { tone: 'error' })
  const go = (made: { id: string }) => {
    void client.invalidateQueries({ queryKey: ['databases'] })
    void navigate(`/databases/${made.id}`)
  }
  const draft = useMutation({
    mutationFn: () => api.draftDatabase(wish),
    onSuccess: setDesign,
    onError,
  })
  const upload = useMutation({ mutationFn: api.importDatabase, onSuccess: go, onError })
  const create = useMutation({ mutationFn: api.createDatabase, onSuccess: go, onError })

  return (
    <>
      <TopBar
        current="Databases"
        heading
        actions={
          <span className="mr-1 flex gap-2">
            <Button disabled={upload.isPending} onClick={() => file.current?.click()}>
              <FileUp size={14} /> Import CSV
            </Button>
            <Button
              onClick={() =>
                setDesign({
                  name: '',
                  title_name: 'Name',
                  properties: [newProperty('Status', 'status'), newProperty('Notes')],
                  views: [],
                })
              }
            >
              <Plus size={14} /> New database
            </Button>
            <input
              ref={file}
              type="file"
              accept=".csv,text/csv"
              aria-label="CSV file"
              className="hidden"
              onChange={(e) => {
                const chosen = e.target.files?.[0]
                if (chosen) upload.mutate(chosen)
                e.target.value = ''
              }}
            />
          </span>
        }
      />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-8 py-7 max-sm:px-4">
          {model && (
            <form
              className="mb-6 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (wish.trim().length > 2) draft.mutate()
              }}
            >
              <input
                aria-label="Describe a database"
                placeholder="Describe one, like “books I want to read, with author and rating”"
                maxLength={1000}
                value={wish}
                onChange={(e) => setWish(e.target.value)}
                className={cx(inputClass, 'min-w-0 flex-1')}
              />
              <Button type="submit" disabled={draft.isPending || wish.trim().length < 3}>
                {draft.isPending && <LoaderCircle size={13} className="animate-spin" />}
                {draft.isPending ? 'Designing it…' : 'Design it'}
              </Button>
            </form>
          )}
          {list.error && <Problem error={list.error} retry={() => void list.refetch()} />}
          {list.data?.length === 0 && (
            <Empty title="No databases yet" icon={Table2}>
              Keep a list of anything, with the columns you need: applications, books, plants,
              expenses.
            </Empty>
          )}
          <ul>
            {list.data?.map((d) => (
              <li key={d.id} className="border-b border-line">
                <Link
                  to={`/databases/${d.id}`}
                  className="flex h-11 items-center gap-3 px-1 text-[13px] hover:bg-hover"
                >
                  <Table2 size={15} className="text-faint" />
                  <span className="min-w-0 flex-1 truncate font-medium">{d.name}</span>
                  <span className="text-xs text-faint tabular-nums">
                    {d.records} record{d.records === 1 ? '' : 's'}
                  </span>
                  <span className="w-28 text-right text-xs text-faint">
                    {timeAgo(d.updated_at)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {design && (
        <DesignDialog
          start={design}
          busy={create.isPending}
          onCreate={(d) => create.mutate(d)}
          onClose={() => setDesign(null)}
        />
      )}
    </>
  )
}

function DesignDialog({
  start,
  busy,
  onCreate,
  onClose,
}: {
  start: DatabaseDesign
  busy: boolean
  onCreate: (design: DatabaseDesign) => void
  onClose: () => void
}) {
  const [design, setDesign] = useState(start)
  const set = (change: Partial<DatabaseDesign>) => setDesign({ ...design, ...change })
  const { properties } = design
  return (
    <Dialog
      open
      wide="medium"
      onClose={onClose}
      title="New database"
      description="You can change all of this later."
    >
      <form
        className="space-y-4 text-[13px]"
        onSubmit={(e) => {
          e.preventDefault()
          // The server chooses views that fit the final columns.
          onCreate({ ...design, views: [] })
        }}
      >
        <div className="flex gap-3">
          <label className="min-w-0 flex-1">
            <span className="mb-1 block font-medium">Name</span>
            <input
              required
              maxLength={200}
              value={design.name}
              onChange={(e) => set({ name: e.target.value })}
              className={cx(inputClass, 'w-full')}
            />
          </label>
          <label className="w-44">
            <span className="mb-1 block font-medium">Main column</span>
            <input
              required
              maxLength={100}
              value={design.title_name}
              onChange={(e) => set({ title_name: e.target.value })}
              className={cx(inputClass, 'w-full')}
            />
          </label>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1 font-medium">Other columns</legend>
          {properties.map((p) => (
            <div key={p.id} className="flex gap-1 rounded-lg p-2.5 shadow-lift">
              <div className="min-w-0 flex-1">
                <PropertyFields
                  property={p}
                  onChange={(next) =>
                    set({ properties: properties.map((o) => (o.id === p.id ? next : o)) })
                  }
                />
              </div>
              <IconButton
                icon={Trash2}
                label={`Remove ${p.name || 'this column'}`}
                onClick={() => set({ properties: properties.filter((o) => o.id !== p.id) })}
              />
            </div>
          ))}
          <Button onClick={() => set({ properties: [...properties, newProperty('')] })}>
            <Plus size={13} /> Add a column
          </Button>
        </fieldset>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            Create
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
