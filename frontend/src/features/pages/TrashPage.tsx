import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { PageIcon } from '@/components/PageIcon'
import { Button, Dialog, Empty, Problem } from '@/components/ui'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { PageSummary } from '@/types'
import { pageTitle, timeAgo } from '@/utils'

import { usePageActions } from './usePages'

export function TrashPage() {
  const trash = useQuery({ queryKey: ['trash'], queryFn: api.trash })
  const { restore, refresh } = usePageActions()
  const toast = useUi((s) => s.toast)
  const [doomed, setDoomed] = useState<PageSummary | null>(null)
  const remove = useMutation({
    mutationFn: api.deleteForever,
    onSettled: refresh,
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  return (
    <>
      <TopBar current="Trash" />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-8 py-12">
          <h1 className="font-serif text-3xl font-semibold tracking-tight">Trash</h1>
          <p className="mt-1.5 text-soft">
            Pages stay here until you restore them or delete them for good.
          </p>
          {trash.error && <Problem error={trash.error} retry={() => trash.refetch()} />}
          {trash.data?.length === 0 && <Empty title="The trash is empty" />}
          <ul className="mt-6">
            {trash.data?.map((page) => (
              <li
                key={page.id}
                className="flex items-center gap-3 border-b border-line py-2.5 text-[13px]"
              >
                <PageIcon name={page.icon} />
                <span className="min-w-0 flex-1 truncate font-medium">{pageTitle(page)}</span>
                <span className="text-faint">Deleted {timeAgo(page.deleted_at!)}</span>
                <Button onClick={() => restore.mutate(page.id)}>Restore</Button>
                <Button variant="danger" onClick={() => setDoomed(page)}>
                  Delete forever
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <Dialog
        open={!!doomed}
        onClose={() => setDoomed(null)}
        title={`Delete “${doomed ? pageTitle(doomed) : ''}” forever?`}
        description="The page, the pages trashed with it and their version history will be erased. This can't be undone."
      >
        <div className="flex justify-end gap-2">
          <Button onClick={() => setDoomed(null)}>Cancel</Button>
          <Button
            variant="danger"
            onClick={() => {
              if (doomed) remove.mutate(doomed.id)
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
