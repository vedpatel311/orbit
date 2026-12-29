import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Ellipsis, FilePlus2, Plus, Trash2, X } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'

import { Tabs, TextArea } from '@/components/fields'
import { OrbitRing } from '@/components/OrbitRing'
import { PageIcon } from '@/components/PageIcon'
import { Empty, IconButton, Menu, Problem } from '@/components/ui'
import { LinkedFiles } from '@/features/files/LinkedFiles'
import { usePages } from '@/features/pages/usePages'
import { Board } from '@/features/tasks/Board'
import { QuickAdd } from '@/features/tasks/QuickAdd'
import { DateField, LinkedRow, Links } from '@/features/tasks/TaskPanel'
import { TaskRow } from '@/features/tasks/TaskRow'
import { byUrgency } from '@/features/tasks/TasksPage'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Milestone, ProjectColor, ProjectDetail, Task } from '@/types'
import { cx, pageTitle, timeAgo } from '@/utils'
import { addDays, daysBetween, dueLabel, fromIso, today } from '@/utils/dates'

import { progressText, StatusSelect, useProjectUpdate } from './ProjectsPage'

const VIEWS = { list: 'List', board: 'Board', timeline: 'Timeline' }
type View = keyof typeof VIEWS

export function ProjectPage() {
  const { projectId = '' } = useParams()
  const project = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => api.project(projectId),
  })
  const crumbs = [{ label: 'Projects', to: '/projects' }]
  if (project.error) {
    return (
      <>
        <TopBar crumbs={crumbs} />
        <Problem error={project.error} />
      </>
    )
  }
  if (!project.data) return <TopBar crumbs={crumbs} />
  return <Loaded key={projectId} project={project.data} />
}

function useProjectChange() {
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  return useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSettled: () => {
      for (const key of ['project', 'projects', 'pages', 'trash-items', 'tasks'])
        void client.invalidateQueries({ queryKey: [key] })
    },
    onError: (e) => toast(e.message, { tone: 'error' }),
  }).mutate
}

function Loaded({ project }: { project: ProjectDetail }) {
  const update = useProjectUpdate()
  const change = useProjectChange()
  const navigate = useNavigate()
  const toast = useUi((s) => s.toast)
  const { data: pages = [] } = usePages()
  const [params, setParams] = useSearchParams()
  const requested = params.get('view') as View
  const view: View = requested in VIEWS ? requested : 'list'
  const { data: tasks = [] } = useQuery({
    queryKey: ['tasks', 'project', project.id],
    queryFn: () => api.tasks({ scope: 'all', project_id: project.id }),
  })
  const linked = project.pages.map((p) => p.id)

  const newNote = () =>
    change(async () => {
      const page = await api.createPage({ title: `${project.name} notes` })
      await api.setProjectPages(project.id, [...linked, page.id])
      navigate(`/pages/${page.id}`)
    })

  return (
    <>
      <TopBar
        heading="hidden"
        crumbs={[{ label: 'Projects', to: '/projects' }]}
        current={project.name}
        actions={
          <Menu
            align="end"
            trigger={<IconButton icon={Ellipsis} label="Project actions" tip={false} />}
            items={[
              { label: 'New project note', icon: FilePlus2, onSelect: newNote },
              'separator',
              {
                label: 'Move to trash',
                icon: Trash2,
                danger: true,
                onSelect: () =>
                  change(async () => {
                    await api.deleteProject(project.id)
                    navigate('/projects')
                    toast('Project moved to trash. Its tasks are still in your task list.', {
                      action: {
                        label: 'Undo',
                        run: () =>
                          change(() => api.restoreItem({ kind: 'project', id: project.id })),
                      },
                    })
                  }),
              },
            ]}
          />
        }
      />
      <div className="flex-1 overflow-y-auto lg:grid lg:grid-cols-[1fr_290px]">
        <div className="min-w-0 pt-7 pb-16">
          <div className="flex items-start gap-4 px-6">
            <ColorPicker
              value={project.color}
              onPick={(color) => update.mutate({ id: project.id, color })}
            >
              <OrbitRing
                value={project.progress}
                color={project.color}
                size={46}
                label="Project progress"
              />
            </ColorPicker>
            <div className="min-w-0 flex-1">
              <TextArea
                singleLine
                label="Project name"
                value={project.name}
                onSave={(name) => update.mutate({ id: project.id, name })}
                className="text-[22px] leading-tight font-semibold tracking-[-0.02em]"
              />
              <p className="mt-0.5 text-[13px] text-faint">
                {project.progress === null ? 'No tasks yet' : `${progressText(project)} done`}
              </p>
            </div>
          </div>
          <TextArea
            label="Summary"
            placeholder="What is this project about?"
            value={project.summary}
            onSave={(summary) => update.mutate({ id: project.id, summary })}
            className="mt-4 px-6 text-soft"
          />
          <div className="mt-6 flex h-10 items-center border-b border-line px-6">
            <h2 className="flex-1 text-[13px] font-semibold">Tasks</h2>
            <Tabs
              label="Task view"
              value={view}
              options={VIEWS}
              onChange={(next) => setParams({ view: next }, { replace: true })}
            />
          </div>
          {view !== 'timeline' && (
            <QuickAdd flush defaults={{ project_id: project.id }} placeholder="Add a task" />
          )}
          {view === 'list' && <TaskList tasks={tasks} />}
          {view === 'board' && <Board tasks={tasks} showProject={false} className="p-4" />}
          {view === 'timeline' && <Timeline project={project} tasks={tasks} />}
        </div>
        <div className="border-line px-5 pt-7 pb-16 max-lg:border-t lg:border-l">
          <dl className="mb-5 grid grid-cols-[72px_1fr] items-center gap-y-1 text-[13px]">
            <dt className="text-faint">Status</dt>
            <dd>
              <StatusSelect project={project} />
            </dd>
            <dt className="text-faint">Starts</dt>
            <dd>
              <DateField
                label="Start date"
                value={project.start_date}
                onSave={(start_date) => update.mutate({ id: project.id, start_date })}
              />
            </dd>
            <dt className="text-faint">Due</dt>
            <dd>
              <DateField
                label="Due date"
                value={project.due_date}
                onSave={(due_date) => update.mutate({ id: project.id, due_date })}
              />
            </dd>
          </dl>
          <section className="border-t border-line pt-4">
            <h3 className="text-[12.5px] font-semibold">Objectives</h3>
            <TextArea
              label="Objectives"
              placeholder="What does success look like?"
              value={project.objectives}
              onSave={(objectives) => update.mutate({ id: project.id, objectives })}
              className="mt-1 text-[13px]"
            />
          </section>
          <Milestones project={project} change={change} />
          <LinkedFiles kind="project" id={project.id} />
          <Links
            title="Pages"
            add="Link a page"
            options={pages
              .filter((p) => !linked.includes(p.id))
              .map((p) => ({ id: p.id, label: pageTitle(p) }))}
            onAdd={(id) => change(() => api.setProjectPages(project.id, [...linked, id]))}
          >
            {project.pages.map((p) => (
              <LinkedRow
                key={p.id}
                label={pageTitle(p)}
                onRemove={() =>
                  change(() =>
                    api.setProjectPages(
                      project.id,
                      linked.filter((id) => id !== p.id),
                    ),
                  )
                }
              >
                <Link to={`/pages/${p.id}`} className="flex min-w-0 items-center gap-2">
                  <PageIcon name={p.icon} />
                  <span className="truncate">{pageTitle(p)}</span>
                </Link>
              </LinkedRow>
            ))}
          </Links>
          <ActivityList projectId={project.id} stamp={tasks} />
        </div>
      </div>
    </>
  )
}

const COLORS: Record<ProjectColor, string> = {
  violet: 'Violet',
  blue: 'Blue',
  teal: 'Teal',
  green: 'Green',
  amber: 'Amber',
  rose: 'Rose',
}

function ColorPicker({
  value,
  onPick,
  children,
}: {
  value: ProjectColor
  onPick: (color: ProjectColor) => void
  children: ReactNode
}) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label="Change colour"
          title="Change colour"
          className="rounded-full transition-transform hover:scale-105"
        >
          {children}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="animate-pop z-50 flex gap-1 rounded-lg bg-raised p-2 shadow-pop"
        >
          {(Object.keys(COLORS) as ProjectColor[]).map((color) => (
            <Popover.Close asChild key={color}>
              <button
                type="button"
                data-color={color}
                aria-label={COLORS[color]}
                aria-pressed={color === value}
                onClick={() => onPick(color)}
                className="flex size-7 items-center justify-center rounded-md hover:bg-hover"
              >
                <span
                  className={cx(
                    'size-4 rounded-full bg-tint',
                    color === value && 'ring-2 ring-tint ring-offset-2 ring-offset-raised',
                  )}
                />
              </button>
            </Popover.Close>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function TaskList({ tasks }: { tasks: Task[] }) {
  const top = tasks.filter((t) => !t.parent_id)
  const open = top.filter((t) => t.status !== 'done').sort(byUrgency)
  const done = top.filter((t) => t.status === 'done')
  return (
    <>
      <ul>
        {open.map((t) => (
          <TaskRow key={t.id} task={t} showProject={false} flush />
        ))}
      </ul>
      {!top.length && (
        <div className="px-6">
          <Empty title="No tasks in this project yet" />
        </div>
      )}
      {done.length > 0 && (
        <details>
          <summary className="flex h-9 items-center border-b border-line/70 px-6 text-[13px] text-faint hover:text-ink">
            {done.length} completed
          </summary>
          <ul>
            {done.map((t) => (
              <TaskRow key={t.id} task={t} showProject={false} flush />
            ))}
          </ul>
        </details>
      )}
    </>
  )
}

function Milestones({
  project,
  change,
}: {
  project: ProjectDetail
  change: (run: () => Promise<unknown>) => void
}) {
  const [title, setTitle] = useState('')
  const set = (m: Milestone, body: Parameters<typeof api.updateMilestone>[2]) =>
    change(() => api.updateMilestone(project.id, m.id, body))
  return (
    <section className="mt-5 border-t border-line pt-4">
      <h3 className="text-[12.5px] font-semibold">Milestones</h3>
      <ul className="mt-1">
        {project.milestones.map((m) => (
          <li key={m.id} className="group flex items-start gap-2.5 py-1.5 text-[13px]">
            <button
              type="button"
              role="checkbox"
              aria-checked={!!m.completed_at}
              aria-label={`Reach ${m.title}`}
              onClick={() => set(m, { completed: !m.completed_at })}
              className={cx(
                'mt-1 flex size-3.5 shrink-0 rotate-45 items-center justify-center rounded-[3px] border-[1.5px]',
                m.completed_at ? 'border-accent bg-accent text-on-accent' : 'border-faint',
              )}
            >
              {m.completed_at && <Check size={9} strokeWidth={4} className="-rotate-45" />}
            </button>
            <div className="min-w-0 flex-1">
              <TextArea
                singleLine
                label="Milestone title"
                value={m.title}
                onSave={(next) => set(m, { title: next })}
                className={m.completed_at ? 'text-faint line-through' : undefined}
              />
              <DateField
                label={`Due date of ${m.title}`}
                value={m.due_date}
                onSave={(due_date) => set(m, { due_date })}
              />
            </div>
            <IconButton
              icon={X}
              label={`Delete milestone ${m.title}`}
              tip={false}
              className="size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              onClick={() => change(() => api.deleteMilestone(project.id, m.id))}
            />
          </li>
        ))}
      </ul>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!title.trim()) return
          change(() => api.addMilestone(project.id, { title }))
          setTitle('')
        }}
      >
        <Plus size={14} className="text-faint" />
        <input
          aria-label="Add a milestone"
          placeholder="Add a milestone"
          maxLength={300}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="h-8 flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint"
        />
      </form>
    </section>
  )
}

/** Everything with a date, on one shared axis. */
function Timeline({ project, tasks }: { project: ProjectDetail; tasks: Task[] }) {
  const rows = [
    ...tasks
      .filter((t) => !t.parent_id && (t.due_date || t.start_date))
      .map((t) => ({
        id: t.id,
        label: t.title,
        from: t.start_date ?? t.due_date!,
        to: t.due_date ?? t.start_date!,
        done: t.status === 'done',
        point: false,
      })),
    ...project.milestones
      .filter((m) => m.due_date)
      .map((m) => ({
        id: m.id,
        label: m.title,
        from: m.due_date!,
        to: m.due_date!,
        done: !!m.completed_at,
        point: true,
      })),
  ].sort((a, b) => a.from.localeCompare(b.from))
  if (!rows.length)
    return (
      <div className="px-6">
        <Empty title="Nothing to plot yet">Tasks and milestones appear once they have dates.</Empty>
      </div>
    )
  const marks = [
    ...rows.flatMap((r) => [r.from, r.to]),
    ...[project.start_date, project.due_date].filter((d) => d !== null),
    today(),
  ].sort()
  const first = marks[0]!
  const span = Math.max(1, daysBetween(first, marks.at(-1)!) + 1)
  const at = (iso: string) => (daysBetween(first, iso) / span) * 100
  // Whole weeks apart, and never more than about six labels.
  const step = Math.max(1, Math.ceil(span / 7 / 6)) * 7
  const ticks = Array.from({ length: Math.ceil(span / step) }, (_, i) => addDays(first, i * step))
  return (
    <div className="relative px-6 pt-3" data-color={project.color}>
      <div className="relative mb-1 ml-[36%] h-5 text-xs text-faint">
        {ticks.map((day) => (
          <span key={day} className="absolute whitespace-nowrap" style={{ left: `${at(day)}%` }}>
            {fromIso(day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
          </span>
        ))}
      </div>
      <ul>
        {rows.map((r) => (
          <li key={r.id} className="flex h-9 items-center text-[13px]">
            <span className={cx('w-[36%] truncate pr-3', r.done && 'text-faint line-through')}>
              {r.label}
            </span>
            <span className="relative h-full flex-1">
              {ticks.map((day) => (
                <span
                  key={day}
                  aria-hidden="true"
                  className="absolute inset-y-0 w-px bg-line"
                  style={{ left: `${at(day)}%` }}
                />
              ))}
              <span
                aria-hidden="true"
                className="absolute inset-y-0 w-px bg-ink/40"
                style={{ left: `${at(today())}%` }}
              />
              <span
                title={
                  r.from === r.to ? dueLabel(r.to) : `${dueLabel(r.from)} to ${dueLabel(r.to)}`
                }
                className={cx(
                  'absolute top-1/2 -translate-y-1/2',
                  r.point ? 'size-2.5 rotate-45 rounded-[2px]' : 'h-4 min-w-2 rounded-[5px]',
                  r.done ? 'bg-faint/50' : r.to < today() ? 'bg-danger' : 'bg-tint',
                )}
                style={{
                  left: `${at(r.from)}%`,
                  width: r.point ? undefined : `${((daysBetween(r.from, r.to) + 1) / span) * 100}%`,
                }}
              />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const VERBS: Record<string, string> = {
  created: 'Added',
  completed: 'Completed',
  reopened: 'Reopened',
  active: 'Started',
  planned: 'Back to planned:',
  paused: 'Paused',
}

function ActivityList({ projectId, stamp }: { projectId: string; stamp: unknown }) {
  const { data = [] } = useQuery({
    // Tasks changing means there may be new activity to show.
    queryKey: ['project', projectId, 'activity', stamp],
    queryFn: () => api.projectActivity(projectId),
    placeholderData: (old) => old,
  })
  return (
    <section className="mt-5 border-t border-line pt-4">
      <h3 className="text-[12.5px] font-semibold">Activity</h3>
      <ul className="mt-1.5 space-y-1.5 text-[13px]">
        {data.slice(0, 12).map((a) => (
          <li key={a.id} className="text-soft">
            {VERBS[a.action] ?? a.action} {a.title}
            <span className="block text-xs text-faint">{timeAgo(a.created_at)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
