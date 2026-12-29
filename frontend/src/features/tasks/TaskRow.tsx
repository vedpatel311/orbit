import { Ban, Check, ListChecks, Repeat } from 'lucide-react'

import type { Project, Task } from '@/types'
import { cx } from '@/utils'
import { dueLabel, formatMinutes, repeatLabel, today } from '@/utils/dates'

import { useOpenTask, useProjects, useTaskActions } from './useTasks'

export const PRIORITIES = ['None', 'Low', 'Medium', 'High']

export function TaskCheck({ task }: { task: Task }) {
  const { toggle } = useTaskActions()
  const done = task.status === 'done'
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={`Complete ${task.title}`}
      onClick={(e) => {
        e.stopPropagation()
        toggle(task)
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className={cx(
        'group/check flex size-[17px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors',
        done
          ? 'border-accent bg-accent text-on-accent'
          : task.status === 'in_progress'
            ? 'border-accent'
            : 'border-faint hover:border-accent',
      )}
    >
      <Check
        size={11}
        strokeWidth={3}
        className={done ? '' : 'text-accent opacity-0 group-hover/check:opacity-100'}
      />
    </button>
  )
}

export function PriorityMark({ level }: { level: number }) {
  if (!level) return null
  return (
    <span
      role="img"
      aria-label={`${PRIORITIES[level]} priority`}
      title={`${PRIORITIES[level]} priority`}
      className="flex h-3 items-end gap-[2px]"
    >
      {[1, 2, 3].map((n) => (
        <span
          key={n}
          className={cx(
            'w-[3px] rounded-[1px]',
            n > level ? 'bg-active' : level === 3 ? 'bg-danger' : 'bg-soft',
          )}
          style={{ height: 3 + n * 3 }}
        />
      ))}
    </span>
  )
}

export function TaskMeta({
  task,
  project,
  className,
}: {
  task: Task
  project?: Project
  className?: string
}) {
  const late = !!task.due_date && task.status !== 'done' && task.due_date < today()
  return (
    <span
      className={cx('flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint', className)}
    >
      {task.blocked && task.status !== 'done' && (
        <span className="flex items-center gap-1 text-warn">
          <Ban size={12} /> Waiting
        </span>
      )}
      {project && <span className="max-w-36 truncate">{project.name}</span>}
      {task.tags.map((tag) => (
        <span key={tag}>#{tag}</span>
      ))}
      {task.subtask_total > 0 && (
        <span className="flex items-center gap-1">
          <ListChecks size={12} /> {task.subtask_done}/{task.subtask_total}
        </span>
      )}
      {task.estimate_minutes && <span>{formatMinutes(task.estimate_minutes)}</span>}
      {task.recurrence && <Repeat size={12} role="img" aria-label={repeatLabel(task.recurrence)} />}
      {task.due_date && (
        <span className={cx(late && 'font-medium text-danger')}>{dueLabel(task.due_date)}</span>
      )}
      <PriorityMark level={task.priority} />
    </span>
  )
}

export function TaskRow({ task, showProject = true }: { task: Task; showProject?: boolean }) {
  const { open } = useOpenTask()
  const { data: projects } = useProjects()
  const project = showProject ? projects?.find((p) => p.id === task.project_id) : undefined
  return (
    <li className="flex min-h-9 items-center gap-3 rounded-md px-2 hover:bg-hover">
      <TaskCheck task={task} />
      <button
        type="button"
        onClick={() => open(task.id)}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 py-1.5 text-left"
      >
        <span
          className={cx(
            'min-w-0 flex-1 basis-40 truncate text-[13.5px]',
            task.status === 'done' && 'text-faint line-through',
          )}
        >
          {task.title}
        </span>
        <TaskMeta task={task} project={project} />
      </button>
    </li>
  )
}
