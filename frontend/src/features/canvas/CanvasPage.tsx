import { Ellipsis, Pencil, Trash2 } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { useParams } from 'react-router'

import { NameDialog } from '@/components/NameDialog'
import { IconButton, Menu, Problem } from '@/components/ui'
import { TopBar } from '@/layouts/TopBar'

import { useCanvas, useCanvasActions } from './useCanvas'

const Board = lazy(() => import('./Board'))

export function CanvasPage() {
  const { canvasId = '' } = useParams()
  const { data, error, refetch } = useCanvas(canvasId)
  const { rename, remove } = useCanvasActions(canvasId)
  const [naming, setNaming] = useState(false)
  const crumbs = [{ label: 'Canvas', to: '/canvas' }]
  if (error)
    return (
      <>
        <TopBar crumbs={crumbs} />
        <Problem error={error} retry={() => void refetch()} />
      </>
    )
  return (
    <>
      <TopBar
        heading="hidden"
        crumbs={crumbs}
        current={data && (data.name || 'Untitled')}
        actions={
          <Menu
            align="end"
            trigger={<IconButton icon={Ellipsis} label="Canvas actions" tip={false} />}
            items={[
              { label: 'Rename', icon: Pencil, onSelect: () => setNaming(true) },
              'separator',
              {
                label: 'Move to trash',
                icon: Trash2,
                danger: true,
                onSelect: () => remove.mutate(),
              },
            ]}
          />
        }
      />
      {data && (
        <Suspense>
          <Board key={data.id} canvas={data} />
        </Suspense>
      )}
      {naming && data && (
        <NameDialog
          title="Rename canvas"
          start={data.name}
          onSave={(name) => rename.mutate(name)}
          onClose={() => setNaming(false)}
        />
      )}
    </>
  )
}
