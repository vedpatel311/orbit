import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, CircleCheck, File, Folders, Rows3, Shapes, Table2 } from 'lucide-react'
import { useState } from 'react'

import { PageIcon } from '@/components/PageIcon'
import { Button, Dialog, Empty, Problem } from '@/components/ui'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { TrashItem } from '@/types'
import { pageTitle, timeAgo } from '@/utils'

type Row = Omit<TrashItem, 'kind'> & { kind: TrashItem['kind'] | 'page'; icon?: string | null }
const ICONS = {
  task: CircleCheck,
  project: Folders,
  event: CalendarDays,
  database: Table2,
  record: Rows3,
  canvas: Shapes,
  file: File,
}

export function TrashPage() {
  const pages = useQuery({ queryKey: ['trash'], queryFn: api.trash })
  const others = useQuery({ queryKey: ['trash-items'], queryFn: api.trashItems })
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const [doomed, setDoomed] = useState<Row | null>(null)
  const change = useMutation({
    mutationFn: ({ row, action }: { row: Row; action: 'restore' | 'delete' }): Promise<unknown> => {
      const { kind, id } = row
      if (kind === 'page') return action === 'restore' ? api.restorePage(id) : api.deleteForever(id)
      const item = { kind, id }
      return action === 'restore' ? api.restoreItem(item) : api.deleteItemForever(item)
    },
    onSettled: () => client.invalidateQueries(),
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  const error = pages.error ?? others.error
  const rows: Row[] = [
    ...(pages.data ?? []).map((p) => ({
      kind: 'page' as const,
      id: p.id,
      title: pageTitle(p),
      icon: p.icon,
      deleted_at: p.deleted_at!,
    })),
    ...(others.data ?? []),
  ].sort((a, b) => b.deleted_at.localeCompare(a.deleted_at))

  return (
    <>
      <TopBar current="Trash" heading />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-8 py-7">
          <p className="mt-1.5 text-soft">
            Things stay here until you restore them or delete them for good.
          </p>
          {error && <Problem error={error} retry={() => client.invalidateQueries()} />}
          {pages.data && others.data && !rows.length && <Empty title="The trash is empty" />}
          <ul className="mt-6">
            {rows.map((row) => {
              const Icon = row.kind !== 'page' && ICONS[row.kind]
              return (
                <li
                  key={row.id}
                  className="flex items-center gap-3 border-b border-line py-2.5 text-[13px]"
                >
                  {Icon ? (
                    <Icon size={15} role="img" aria-label={row.kind} className="text-faint" />
                  ) : (
                    <PageIcon name={row.icon ?? null} />
                  )}
                  <span className="min-w-0 flex-1 truncate font-medium">{row.title}</span>
                  <span className="text-faint">Deleted {timeAgo(row.deleted_at)}</span>
                  <Button onClick={() => change.mutate({ row, action: 'restore' })}>Restore</Button>
                  <Button variant="danger" onClick={() => setDoomed(row)}>
                    Delete forever
                  </Button>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
      <Dialog
        open={!!doomed}
        onClose={() => setDoomed(null)}
        title={`Delete “${doomed?.title ?? ''}” forever?`}
        description={
          doomed?.kind === 'page'
            ? "The page, the pages trashed with it and their version history will be erased. This can't be undone."
            : doomed?.kind === 'database'
              ? "All of its records will be erased. This can't be undone."
              : "This can't be undone."
        }
      >
        <div className="flex justify-end gap-2">
          <Button onClick={() => setDoomed(null)}>Cancel</Button>
          <Button
            variant="danger"
            onClick={() => {
              if (doomed) change.mutate({ row: doomed, action: 'delete' })
              setDoomed(null)
            }}
          >
            Delete forever
          </Button>
        </div>
      </Dialog>
    </>
  )
}
