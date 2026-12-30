import { useQuery } from '@tanstack/react-query'
import { CircleCheck } from 'lucide-react'
import { useSearchParams } from 'react-router'

import { Tabs } from '@/components/fields'
import { Empty, Problem } from '@/components/ui'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import type { Task } from '@/types'
import { cx } from '@/utils'
import { addDays, dueLabel, today } from '@/utils/dates'

import { Board } from './Board'
import { QuickAdd } from './QuickAdd'
import { TaskRow } from './TaskRow'
import { useActiveTasks } from './useTasks'

const VIEWS = {
  next: 'Next',
  all: 'All',
  today: 'Today',
  upcoming: 'Upcoming',
  overdue: 'Overdue',
  board: 'Board',
  completed: 'Completed',
}
type View = keyof typeof VIEWS
type Group = { title: string; tasks: Task[] }

export const byUrgency = (a: Task, b: Task) =>
  (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') ||
  b.priority - a.priority ||
  a.position - b.position

export function groupTasks(tasks: Task[], view: View, now: string): Group[] {
  const open = tasks.filter((t) => t.status !== 'done' && !t.parent_id).sort(byUrgency)
  const late = open.filter((t) => t.due_date && t.due_date < now)
  const due = open.filter((t) => t.due_date === now)
  const started = open.filter(
    (t) => t.start_date && t.start_date <= now && (!t.due_date || t.due_date > now),
  )
  const later = open.filter((t) => t.due_date && t.due_date > now)
  const groups: Group[] =
    view === 'overdue'
      ? [{ title: 'Overdue', tasks: late }]
      : view === 'today'
        ? [
            { title: 'Overdue', tasks: late },
            { title: 'Due today', tasks: due },
            { title: 'Started', tasks: started },
          ]
        : view === 'upcoming'
          ? [
              ...Array.from({ length: 7 }, (_, i) => addDays(now, i + 1)).map((d) => ({
                title: dueLabel(d, now),
                tasks: later.filter((t) => t.due_date === d),
              })),
              { title: 'Later', tasks: later.filter((t) => t.due_date! > addDays(now, 7)) },
            ]
          : [
              { title: 'Overdue', tasks: late },
              { title: 'Today', tasks: due },
              { title: 'Upcoming', tasks: later },
              { title: 'No date', tasks: open.filter((t) => !t.due_date) },
            ]
  return groups.filter((g) => g.tasks.length)
}

/** Finished tasks, latest first. One that was ticked a moment ago is only in the open list yet. */
export function finishedTasks(active: Task[], done: Task[]): Task[] {
  const all = new Map([...done, ...active].map((t) => [t.id, t]))
  return [...all.values()]
    .filter((t) => t.status === 'done' && !t.parent_id)
    .sort((a, b) => (b.completed_at ?? '9999').localeCompare(a.completed_at ?? '9999'))
}

const NOTHING: Record<View, string> = {
  next: 'Nothing is pressing',
  all: 'No tasks yet',
  today: 'Nothing due today',
  upcoming: 'Nothing coming up',
  overdue: 'Nothing is overdue',
  board: '',
  completed: 'No completed tasks yet',
}

const sentence = (reasons: string[]) => {
  const text = reasons.join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function TasksPage() {
  const [params, setParams] = useSearchParams()
  const requested = params.get('view') as View
  const view: View = requested in VIEWS ? requested : 'all'
  const tasks = useActiveTasks()
  const done = useQuery({
    queryKey: ['tasks', 'done'],
    queryFn: () => api.tasks({ scope: 'done' }),
  })
  const finished = finishedTasks(tasks.data ?? [], done.data ?? [])
  const next = useQuery({
    queryKey: ['tasks', 'next'],
    queryFn: api.nextTasks,
    enabled: view === 'next',
  })
  const current = view === 'completed' ? done : view === 'next' ? next : tasks
  const groups =
    view === 'completed'
      ? [{ title: 'Latest first', tasks: done.data ?? [] }].filter((g) => g.tasks.length)
      : [
          ...groupTasks(tasks.data ?? [], view, today()),
          ...(view === 'all' && finished.length ? [{ title: 'Completed', tasks: finished }] : []),
        ]

  const now = today()
  const open = (tasks.data ?? []).filter((t) => t.status !== 'done' && !t.parent_id)
  const counts = {
    all: open.length + finished.length,
    today: open.filter((t) => t.due_date === now).length,
    overdue: open.filter((t) => t.due_date && t.due_date < now).length,
  }

  return (
    <>
      <TopBar current="Tasks" heading>
        <Tabs
          label="View"
          value={view}
          options={VIEWS}
          counts={counts}
          onChange={(next) => setParams({ view: next }, { replace: true })}
        />
      </TopBar>
      <div className="flex flex-1 flex-col overflow-y-auto">
        {view !== 'completed' && view !== 'overdue' && (
          <QuickAdd flush defaults={view === 'today' ? { due_date: now } : undefined} />
        )}
        {current.error && <Problem error={current.error} retry={() => current.refetch()} />}
        {view === 'next' ? (
          <ul>
            {next.data?.map(({ task, reasons }) => (
              <TaskRow key={task.id} task={task} flush note={sentence(reasons)} />
            ))}
          </ul>
        ) : view === 'board' && tasks.data ? (
          <Board tasks={tasks.data} className="flex-1 p-4" />
        ) : (
          groups.map((group) => (
            <section key={group.title}>
              <h2
                className={cx(
                  'sticky top-0 z-10 flex h-8 items-center gap-2 border-b border-line bg-side px-6 text-[12.5px] font-semibold',
                  group.title === 'Overdue' && 'text-danger',
                )}
              >
                {group.title}
                <span className="font-normal text-faint tabular-nums">{group.tasks.length}</span>
              </h2>
              <ul>
                {group.tasks.map((task) => (
                  <TaskRow key={task.id} task={task} flush />
                ))}
              </ul>
            </section>
          ))
        )}
        {current.data &&
          view !== 'board' &&
          !(view === 'next' ? next.data?.length : groups.length) && (
            <Empty title={NOTHING[view]} icon={CircleCheck}>
              {view === 'next' &&
                'Tasks with a date, a priority or others waiting for them are put in order here.'}
              {view === 'all' &&
                'Type one above. Dates, tags and priority are picked up as you write.'}
            </Empty>
          )}
      </div>
    </>
  )
}
