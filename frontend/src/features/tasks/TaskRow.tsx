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
            ? 'border-accent text-accent'
            : 'border-faint/70 hover:border-accent',
      )}
    >
      {task.status === 'in_progress' && (
        <svg
          viewBox="0 0 10 10"
          className="size-2.5 group-hover/check:hidden"
          aria-hidden="true"
          fill="currentColor"
        >
          <path d="M5 0a5 5 0 0 1 0 10Z" />
        </svg>
      )}
      <Check
        size={11}
        strokeWidth={3}
        className={cx(
          !done && 'text-accent opacity-0 group-hover/check:opacity-100',
          task.status === 'in_progress' && 'hidden group-hover/check:block',
        )}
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

const tagClass = 'rounded-full px-1.5 leading-[18px] shadow-[inset_0_0_0_1px_var(--line)]'

export function ProjectName({ project }: { project: Project }) {
  return (
    <span data-color={project.color} className="flex min-w-0 items-center gap-1.5">
      <span className="size-1.5 shrink-0 rounded-full bg-tint" />
      <span className="max-w-36 truncate">{project.name}</span>
    </span>
  )
}

function Due({ task }: { task: Task }) {
  if (!task.due_date) return null
  const open = task.status !== 'done'
  return (
    <span
      className={cx(
        open && task.due_date < today() && 'font-medium text-danger',
        open && task.due_date === today() && 'font-medium text-ink',
      )}
    >
      {dueLabel(task.due_date)}
    </span>
  )
}

export function TaskMeta({
  task,
  project,
  className,
  columns,
}: {
  task: Task
  project?: Project
  className?: string
  /** Dates and priorities line up from row to row. */
  columns?: boolean
}) {
  return (
    <span
      className={cx('flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint', className)}
    >
      {task.blocked && task.status !== 'done' && (
        <span className="flex items-center gap-1 text-warn">
          <Ban size={12} /> Waiting
        </span>
      )}
      {task.tags.map((tag) => (
        <span key={tag} className={tagClass}>
          {tag}
        </span>
      ))}
      {project && <ProjectName project={project} />}
      {task.subtask_total > 0 && (
        <span className="flex items-center gap-1 tabular-nums">
          <ListChecks size={12} /> {task.subtask_done}/{task.subtask_total}
        </span>
      )}
      {task.estimate_minutes && <span>{formatMinutes(task.estimate_minutes)}</span>}
      {task.recurrence && <Repeat size={12} role="img" aria-label={repeatLabel(task.recurrence)} />}
      {columns ? (
        <>
          <span className="@lg:min-w-16 @lg:text-right">
            <Due task={task} />
          </span>
          <span className="@lg:w-3.5">
            <PriorityMark level={task.priority} />
          </span>
        </>
      ) : (
        <>
          <Due task={task} />
          <PriorityMark level={task.priority} />
        </>
      )}
    </span>
  )
}

export function TaskRow({
  task,
  showProject = true,
  flush,
  note,
}: {
  task: Task
  showProject?: boolean
  /** Reaches both edges of the screen, in a list that is the screen. */
  flush?: boolean
  /** Said under the title, e.g. why the task is here. */
  note?: string
}) {
  const { taskId, open } = useOpenTask()
  const { data: projects } = useProjects()
  const project = showProject ? projects?.find((p) => p.id === task.project_id) : undefined
  return (
    <li
      className={cx(
        '@container flex min-h-9 items-center gap-3 transition-colors',
        flush ? 'border-b border-line/70 px-6' : '-mx-2 rounded-md px-2',
        taskId === task.id ? 'bg-accent-soft' : 'hover:bg-hover',
      )}
    >
      <TaskCheck task={task} />
      <button
        type="button"
        onClick={() => open(task.id)}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 py-2 text-left outline-offset-[-2px]"
      >
        <span
          className={cx(
            'min-w-0 flex-1 basis-40 truncate text-[13.5px]',
            task.status === 'done' && 'text-faint line-through',
          )}
        >
          {task.title}
          {note && <span className="block truncate text-xs text-faint">{note}</span>}
        </span>
        <TaskMeta task={task} project={project} columns />
      </button>
    </li>
  )
}
