import { useQuery } from '@tanstack/react-query'
import { Plus, Trash2, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { RepeatSelect, Select, TextArea } from '@/components/fields'
import { PageIcon } from '@/components/PageIcon'
import { IconButton } from '@/components/ui'
import { usePages } from '@/features/pages/usePages'
import { api } from '@/services/api'
import type { Task, TaskInput, TaskStatus } from '@/types'
import { cx, pageTitle, timeAgo } from '@/utils'
import { dueLabel, fromIso } from '@/utils/dates'

import { STATUSES } from './Board'
import { PRIORITIES, TaskCheck } from './TaskRow'
import { useActiveTasks, useOpenTask, useProjects, useTaskActions } from './useTasks'

/** The contextual panel on the right, shown over any screen while `?task=` is set. */
export function TaskPanel() {
  const { taskId, open } = useOpenTask()
  const { data: task, error } = useQuery({
    queryKey: ['task', taskId],
    queryFn: () => api.task(taskId!),
    enabled: !!taskId,
  })
  if (!taskId) return null
  return (
    <aside
      aria-label="Task details"
      onKeyDown={(e) => e.key === 'Escape' && open(null)}
      className="flex w-[360px] shrink-0 flex-col animate-settle border-l border-line bg-bg max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-30 max-lg:shadow-pop"
    >
      {error && (
        <div className="p-5">
          <p role="alert">{error.message}</p>
          <button type="button" className="mt-2 text-accent" onClick={() => open(null)}>
            Close
          </button>
        </div>
      )}
      {task && <TaskDetails key={task.id} task={task} close={() => open(null)} />}
    </aside>
  )
}

function TaskDetails({ task, close }: { task: Task; close: () => void }) {
  const { update, remove } = useTaskActions()
  const { open } = useOpenTask()
  const { data: projects = [] } = useProjects()
  const { data: project } = useQuery({
    queryKey: ['project', task.project_id],
    queryFn: () => api.project(task.project_id!),
    enabled: !!task.project_id,
  })
  const { data: active = [] } = useActiveTasks()
  const { data: pages = [] } = usePages()
  const { data: completions = [] } = useQuery({
    queryKey: ['completions', task.id],
    queryFn: () => api.completions(task.id),
  })
  const save = (change: TaskInput) => update.mutate({ id: task.id, ...change })
  const parent = active.find((t) => t.id === task.parent_id)
  const candidates = active.filter(
    (t) => t.id !== task.id && t.status !== 'done' && !task.depends_on.includes(t.id),
  )

  return (
    <>
      <header className="flex h-12 shrink-0 items-center gap-1 pr-2 pl-5">
        <span className="min-w-0 flex-1 truncate text-xs text-faint">
          {parent ? (
            <button type="button" className="hover:text-ink" onClick={() => open(parent.id)}>
              Part of {parent.title}
            </button>
          ) : (
            `Added ${timeAgo(task.created_at)}`
          )}
        </span>
        <IconButton
          icon={Trash2}
          label="Move task to trash"
          onClick={() => {
            remove.mutate(task)
            close()
          }}
        />
        <IconButton icon={X} label="Close task" onClick={close} />
      </header>
      <div className="flex-1 overflow-y-auto px-5 pb-10">
        <div className="flex gap-3">
          <span className="mt-[5px]">
            <TaskCheck task={task} />
          </span>
          <TextArea
            singleLine
            label="Task title"
            value={task.title}
            onSave={(title) => save({ title })}
            className="text-[17px] leading-snug font-semibold"
          />
        </div>
        <TextArea
          label="Description"
          placeholder="Add details"
          value={task.description}
          onSave={(description) => save({ description })}
          className="mt-3 min-h-14 text-[13.5px] text-soft"
        />

        <dl className="mt-4 grid grid-cols-[92px_1fr] items-center gap-y-1">
          <Field label="Status">
            <Select
              aria-label="Status"
              value={task.status}
              onChange={(e) => save({ status: e.target.value as TaskStatus })}
            >
              {Object.entries(STATUSES).map(([key, text]) => (
                <option key={key} value={key}>
                  {text}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Priority">
            <Select
              aria-label="Priority"
              value={task.priority}
              onChange={(e) => save({ priority: Number(e.target.value) })}
            >
              {PRIORITIES.map((text, i) => (
                <option key={text} value={i}>
                  {text}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Due">
            <DateField
              label="Due date"
              value={task.due_date}
              onSave={(v) => save({ due_date: v })}
            />
          </Field>
          <Field label="Start">
            <DateField
              label="Start date"
              value={task.start_date}
              onSave={(v) => save({ start_date: v })}
            />
          </Field>
          <Field label="Repeat">
            <RepeatSelect value={task.recurrence} onChange={(recurrence) => save({ recurrence })} />
          </Field>
          <Field label="Estimate">
            <Estimate value={task.estimate_minutes} onSave={(v) => save({ estimate_minutes: v })} />
          </Field>
          {!task.parent_id && (
            <Field label="Project">
              <Select
                aria-label="Project"
                value={task.project_id ?? ''}
                onChange={(e) => save({ project_id: e.target.value || null })}
              >
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {!task.parent_id && !!project?.milestones.length && (
            <Field label="Milestone">
              <Select
                aria-label="Milestone"
                value={task.milestone_id ?? ''}
                onChange={(e) => save({ milestone_id: e.target.value || null })}
              >
                <option value="">None</option>
                {project.milestones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Tags">
            <TagEditor tags={task.tags} onSave={(tags) => save({ tags })} />
          </Field>
        </dl>

        {!task.parent_id && <Subtasks task={task} />}

        <Links
          title="Waiting for"
          add="Add a task this one waits for"
          options={candidates.map((t) => ({ id: t.id, label: t.title }))}
          onAdd={(id) => save({ depends_on: [...task.depends_on, id] })}
        >
          {task.depends_on.map((id) => (
            <DependencyRow
              key={id}
              id={id}
              onRemove={() => save({ depends_on: task.depends_on.filter((d) => d !== id) })}
            />
          ))}
        </Links>

        <Links
          title="Pages"
          add="Link a page"
          options={pages
            .filter((p) => !task.page_ids.includes(p.id))
            .map((p) => ({ id: p.id, label: pageTitle(p) }))}
          onAdd={(id) => save({ page_ids: [...task.page_ids, id] })}
        >
          {task.page_ids.map((id) => {
            const page = pages.find((p) => p.id === id)
            return (
              page && (
                <LinkedRow
                  key={id}
                  label={pageTitle(page)}
                  onRemove={() => save({ page_ids: task.page_ids.filter((p) => p !== id) })}
                >
                  <Link to={`/pages/${id}`} className="flex items-center gap-2 truncate">
                    <PageIcon name={page.icon} /> {pageTitle(page)}
                  </Link>
                </LinkedRow>
              )
            )
          })}
        </Links>

        {completions.length > 0 && (
          <section className="mt-6">
            <h3 className="text-xs font-medium text-faint">Completed</h3>
            <ul className="mt-1 text-[13px] text-soft">
              {completions.slice(0, 10).map((c) => (
                <li key={c.id} className="py-0.5">
                  {new Date(c.completed_at).toLocaleString(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-[13px] text-faint">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  )
}

/** Reads as “Friday”. Focusing it shows the full date to type, and a click opens the picker. */
export function DateField({
  label,
  value,
  onSave,
  empty = 'None',
}: {
  label: string
  value: string | null
  onSave: (value: string | null) => void
  empty?: string
}) {
  // Typing a date passes through partial and wrong ones, so it is saved on leaving the field.
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (next: string | null) => {
    setDraft(null)
    if (next !== null && (next || null) !== value) onSave(next || null)
  }
  return (
    <span className="group/date inline-flex items-center gap-1">
      <span className="quiet relative inline-flex items-center">
        <span aria-hidden="true" className={cx('peer-focus:opacity-0', !value && 'text-faint')}>
          {value ? dueLabel(value) : empty}
        </span>
        <input
          type="date"
          aria-label={label}
          title={
            value ? fromIso(value).toLocaleDateString(undefined, { dateStyle: 'full' }) : label
          }
          value={draft ?? value ?? ''}
          max="9999-12-31"
          onClick={(e) => e.currentTarget.showPicker?.()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commit(draft)}
          onKeyDown={(e) => e.key === 'Enter' && commit(draft)}
          className="absolute inset-y-0 left-0 z-10 w-full min-w-8 rounded-md bg-hover px-[7px] opacity-0 focus:w-34 focus:opacity-100"
        />
      </span>
      {value && (
        <IconButton
          icon={X}
          label={`Clear ${label.toLowerCase()}`}
          tip={false}
          className="size-6 opacity-0 group-hover/date:opacity-100 focus-visible:opacity-100"
          onClick={() => {
            setDraft(null)
            onSave(null)
          }}
        />
      )}
    </span>
  )
}

function Estimate({
  value,
  onSave,
}: {
  value: number | null
  onSave: (value: number | null) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const minutes = draft.trim() ? Math.round(Number(draft)) : null
    setDraft(null)
    if (minutes !== value && (minutes === null || (minutes >= 1 && minutes <= 60_000)))
      onSave(minutes)
  }
  return (
    <span className="flex items-center text-[13px] text-faint">
      <input
        type="number"
        aria-label="Estimate in minutes"
        placeholder="None"
        min={1}
        step={5}
        value={draft ?? value ?? ''}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        className={'quiet field-sizing-content min-w-6 text-ink'}
      />
      {(draft ?? value) !== null && <span className="-ml-1">minutes</span>}
    </span>
  )
}

function TagEditor({ tags, onSave }: { tags: string[]; onSave: (tags: string[]) => void }) {
  const [text, setText] = useState('')
  const { data: known = [] } = useQuery({ queryKey: ['tags'], queryFn: api.tags })
  const add = () => {
    const names = text.split(/[,\s]+/).filter(Boolean)
    if (names.length) onSave([...tags, ...names])
    setText('')
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {tags.map((tag) => (
        <span
          key={tag}
          className="flex items-center gap-0.5 rounded-full py-px pr-1 pl-2 text-xs text-soft shadow-[inset_0_0_0_1px_var(--line)]"
        >
          {tag}
          <button
            type="button"
            aria-label={`Remove tag ${tag}`}
            className="rounded p-0.5 hover:bg-active"
            onClick={() => onSave(tags.filter((t) => t !== tag))}
          >
            <X size={11} />
          </button>
        </span>
      ))}
      <input
        aria-label="Add a tag"
        list="known-tags"
        placeholder="Add a tag"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault()
            add()
          }
        }}
        className="h-7 w-24 bg-transparent text-[13px] outline-none placeholder:text-faint"
      />
      <datalist id="known-tags">
        {known.map((t) => (
          <option key={t.name} value={t.name} />
        ))}
      </datalist>
    </div>
  )
}

function Subtasks({ task }: { task: Task }) {
  const { create } = useTaskActions()
  const { open } = useOpenTask()
  const [title, setTitle] = useState('')
  const { data: items = [] } = useQuery({
    queryKey: ['tasks', 'children', task.id],
    queryFn: () => api.tasks({ scope: 'all', parent_id: task.id }),
  })
  return (
    <section className="mt-5 border-t border-line pt-4">
      <h3 className="text-[12.5px] font-semibold">Subtasks</h3>
      <ul className="mt-1">
        {items.map((t) => (
          <li key={t.id} className="flex min-h-8 items-center gap-2.5">
            <TaskCheck task={t} />
            <button
              type="button"
              onClick={() => open(t.id)}
              className={cx(
                'flex-1 text-left text-[13px]',
                t.status === 'done' && 'text-faint line-through',
              )}
            >
              {t.title}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="flex items-center gap-2.5"
        onSubmit={(e) => {
          e.preventDefault()
          if (!title.trim()) return
          create.mutate({ title: title.trim(), parent_id: task.id })
          setTitle('')
        }}
      >
        <Plus size={15} className="ml-px text-faint" />
        <input
          aria-label="Add a subtask"
          placeholder="Add a subtask"
          maxLength={500}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="h-8 flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint"
        />
      </form>
    </section>
  )
}

function DependencyRow({ id, onRemove }: { id: string; onRemove: () => void }) {
  const { open } = useOpenTask()
  const { data: task } = useQuery({ queryKey: ['task', id], queryFn: () => api.task(id) })
  if (!task) return null
  return (
    <LinkedRow label={task.title} onRemove={onRemove}>
      <TaskCheck task={task} />
      <button type="button" className="truncate" onClick={() => open(id)}>
        {task.title}
      </button>
    </LinkedRow>
  )
}

export function Links({
  title,
  add,
  options,
  onAdd,
  children,
}: {
  title: string
  add: string
  options: { id: string; label: string }[]
  onAdd: (id: string) => void
  children: ReactNode
}) {
  return (
    <section className="mt-5 border-t border-line pt-4">
      <h3 className="text-[12.5px] font-semibold">{title}</h3>
      <ul className="mt-1">{children}</ul>
      {options.length > 0 && (
        <select
          aria-label={add}
          value=""
          onChange={(e) => e.target.value && onAdd(e.target.value)}
          className="quiet text-faint hover:text-ink"
        >
          <option value="">{add}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </section>
  )
}

export function LinkedRow({
  label,
  onRemove,
  children,
}: {
  label: string
  onRemove: () => void
  children: ReactNode
}) {
  return (
    <li className="group flex h-8 items-center gap-2.5 text-[13px]">
      <span className="flex min-w-0 flex-1 items-center gap-2.5">{children}</span>
      <IconButton
        icon={X}
        label={`Unlink ${label}`}
        tip={false}
        onClick={onRemove}
        className="size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      />
    </li>
  )
}
