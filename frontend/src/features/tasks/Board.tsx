import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragMoveEvent,
} from '@dnd-kit/core'
import { useState } from 'react'

import type { Project, Task, TaskStatus } from '@/types'
import { cx } from '@/utils'

import { TaskCheck, TaskMeta } from './TaskRow'
import { useOpenTask, useProjects, useTaskActions } from './useTasks'

export const STATUSES: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  done: 'Done',
}
type Drop = { status: TaskStatus; beforeId: string | null }

export function Board({
  tasks,
  showProject = true,
  className,
}: {
  tasks: Task[]
  showProject?: boolean
  className?: string
}) {
  const { move } = useTaskActions()
  const { data: projects } = useProjects()
  const [dragged, setDragged] = useState<Task | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))
  const column = (status: TaskStatus) =>
    tasks.filter((t) => t.status === status && !t.parent_id).sort((a, b) => a.position - b.position)
  const projectOf = (task: Task) =>
    showProject ? projects?.find((p) => p.id === task.project_id) : undefined

  const onDragMove = ({ active, collisions, activatorEvent, delta }: DragMoveEvent) => {
    const over =
      collisions?.find((c) => c.data?.droppableContainer.data.current?.task) ?? collisions?.[0]
    const container = over?.data?.droppableContainer
    if (!container) return setDrop(null)
    const task = container.data.current?.task as Task | undefined
    if (!task) return setDrop({ status: container.id as TaskStatus, beforeId: null })
    const rect = container.rect.current
    const y = (activatorEvent as PointerEvent).clientY + delta.y
    if (rect && y < rect.top + rect.height / 2)
      return setDrop({ status: task.status, beforeId: task.id })
    const list = column(task.status).filter((t) => t.id !== active.id)
    const next = list[list.findIndex((t) => t.id === task.id) + 1]
    setDrop({ status: task.status, beforeId: next?.id ?? null })
  }
  const finish = () => {
    setDragged(null)
    setDrop(null)
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={(e) => setDragged(e.active.data.current?.task ?? null)}
      onDragMove={onDragMove}
      onDragCancel={finish}
      onDragEnd={() => {
        if (dragged && drop && drop.beforeId !== dragged.id)
          move.mutate({ id: dragged.id, ...drop })
        finish()
      }}
    >
      <div className={cx('grid min-h-80 grid-cols-3 gap-3', className)}>
        {(Object.keys(STATUSES) as TaskStatus[]).map((status) => (
          <Column key={status} status={status} count={column(status).length}>
            {column(status).map((task) => (
              <div key={task.id}>
                <DropLine show={drop?.status === status && drop.beforeId === task.id} />
                <Card task={task} project={projectOf(task)} faded={dragged?.id === task.id} />
              </div>
            ))}
            <DropLine show={drop?.status === status && drop.beforeId === null} />
          </Column>
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged && <CardBody task={dragged} project={projectOf(dragged)} className="shadow-pop" />}
      </DragOverlay>
    </DndContext>
  )
}

const DropLine = ({ show }: { show: boolean }) => (
  <div className={cx('mb-2 h-0.5 rounded', show && 'bg-accent')} />
)

function Column({
  status,
  count,
  children,
}: {
  status: TaskStatus
  count: number
  children: React.ReactNode
}) {
  const { setNodeRef } = useDroppable({ id: status })
  return (
    <section
      ref={setNodeRef}
      aria-label={STATUSES[status]}
      className="flex min-w-0 flex-col rounded-lg bg-side p-2"
    >
      <h2 className="flex h-8 gap-2 px-2 pt-1 text-[13px] font-semibold">
        {STATUSES[status]} <span className="font-normal text-faint tabular-nums">{count}</span>
      </h2>
      {children}
    </section>
  )
}

function Card({ task, project, faded }: { task: Task; project?: Project; faded: boolean }) {
  const { open } = useOpenTask()
  const { setNodeRef: setDragRef, listeners } = useDraggable({ id: task.id, data: { task } })
  const { setNodeRef: setDropRef } = useDroppable({ id: `card-${task.id}`, data: { task } })
  return (
    <div
      ref={(node) => {
        setDragRef(node)
        setDropRef(node)
      }}
      {...listeners}
      className={faded ? 'opacity-40' : undefined}
    >
      <CardBody task={task} project={project} onOpen={() => open(task.id)} />
    </div>
  )
}

function CardBody({
  task,
  project,
  onOpen,
  className,
}: {
  task: Task
  project?: Project
  onOpen?: () => void
  className?: string
}) {
  return (
    <div
      className={cx(
        'flex gap-2.5 rounded-lg bg-raised p-3 text-[13px] shadow-lift transition-shadow hover:shadow-pop',
        className,
      )}
    >
      <span className="mt-0.5">
        <TaskCheck task={task} />
      </span>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <span className={cx('break-words', task.status === 'done' && 'text-faint line-through')}>
          {task.title}
        </span>
        <TaskMeta task={task} project={project} className="mt-1.5 empty:hidden" />
      </button>
    </div>
  )
}
