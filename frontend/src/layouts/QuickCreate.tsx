import { CalendarPlus, CirclePlus, FilePlus2, FolderPlus, Inbox, SquarePen } from 'lucide-react'
import { useNavigate } from 'react-router'

import { Dialog, IconButton, Menu } from '@/components/ui'
import { usePageActions } from '@/features/pages/usePages'
import { QuickAdd } from '@/features/tasks/QuickAdd'
import { useUi } from '@/stores/ui'

export function QuickCreate() {
  const { create } = usePageActions()
  const { addingTask, setAddingTask } = useUi()
  const navigate = useNavigate()
  return (
    <>
      <Menu
        trigger={<IconButton icon={SquarePen} label="Create" tip={false} className="text-ink" />}
        items={[
          { label: 'Page', icon: FilePlus2, keys: '⌘J', onSelect: () => create.mutate(null) },
          { label: 'Task', icon: CirclePlus, onSelect: () => setAddingTask(true) },
          { label: 'Event', icon: CalendarPlus, onSelect: () => navigate('/calendar?new=1') },
          { label: 'Project', icon: FolderPlus, onSelect: () => navigate('/projects?new=1') },
          'separator',
          { label: 'Put in the inbox', icon: Inbox, onSelect: () => navigate('/inbox') },
        ]}
      />
      <Dialog open={addingTask} onClose={() => setAddingTask(false)} title="New task">
        <QuickAdd autoFocus onAdded={() => setAddingTask(false)} />
      </Dialog>
    </>
  )
}
