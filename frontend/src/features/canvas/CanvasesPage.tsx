import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Shapes } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { NameDialog } from '@/components/NameDialog'
import { Button, Empty, Problem } from '@/components/ui'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import { timeAgo } from '@/utils'

import { useCanvases } from './useCanvas'

export function CanvasesPage() {
  const list = useCanvases()
  const client = useQueryClient()
  const navigate = useNavigate()
  const toast = useUi((s) => s.toast)
  const [naming, setNaming] = useState(false)
  const create = useMutation({
    mutationFn: api.createCanvas,
    onSuccess: (made) => {
      void client.invalidateQueries({ queryKey: ['canvases'] })
      void navigate(`/canvas/${made.id}`)
    },
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  return (
    <>
      <TopBar
        current="Canvas"
        heading
        actions={
          <Button className="mr-1" onClick={() => setNaming(true)}>
            <Plus size={14} /> New canvas
          </Button>
        }
      />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-8 py-7 max-sm:px-4">
          {list.error && <Problem error={list.error} retry={() => void list.refetch()} />}
          {list.data?.length === 0 && (
            <Empty title="No canvases yet" icon={Shapes}>
              Lay out notes, pages and images freely, and draw how they belong together.
            </Empty>
          )}
          <ul>
            {list.data?.map((c) => (
              <li key={c.id} className="border-b border-line">
                <Link
                  to={`/canvas/${c.id}`}
                  className="flex h-11 items-center gap-3 px-1 text-[13px] hover:bg-hover"
                >
                  <Shapes size={15} className="text-faint" />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {c.name || 'Untitled'}
                  </span>
                  <span className="text-xs text-faint tabular-nums">
                    {c.cards} card{c.cards === 1 ? '' : 's'}
                  </span>
                  <span className="w-28 text-right text-xs text-faint">
                    {timeAgo(c.updated_at)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {naming && (
        <NameDialog
          title="New canvas"
          start=""
          action="Create"
          onSave={(name) => create.mutate(name)}
          onClose={() => setNaming(false)}
        />
      )}
    </>
  )
}
