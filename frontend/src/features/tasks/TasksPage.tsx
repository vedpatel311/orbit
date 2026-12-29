import { useQuery } from '@tanstack/react-query'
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

const NOTHING: Record<View, string> = {
  all: 'No open tasks',
  today: 'Nothing due today',
  upcoming: 'Nothing coming up',
  overdue: 'Nothing is overdue',
  board: '',
  completed: 'No completed tasks yet',
}

export function TasksPage() {
  const [params, setParams] = useSearchParams()
  const requested = params.get('view') as View
  const view: View = requested in VIEWS ? requested : 'all'
  const tasks = useActiveTasks()
  const done = useQuery({
    queryKey: ['tasks', 'done'],
    queryFn: () => api.tasks({ scope: 'done' }),
    enabled: view === 'completed',
  })
  const current = view === 'completed' ? done : tasks
  const groups =
    view === 'completed'
      ? [{ title: 'Latest first', tasks: done.data ?? [] }].filter((g) => g.tasks.length)
      : groupTasks(tasks.data ?? [], view, today())

  return (
    <>
      <TopBar current="Tasks" />
      <div className="flex-1 overflow-y-auto">
        <div
          className={cx('mx-auto px-8 pt-8 pb-20', view === 'board' ? 'max-w-6xl' : 'max-w-3xl')}
        >
          <h1 className="font-serif text-3xl font-semibold tracking-tight">Tasks</h1>
          <div className="mt-4 mb-5 -ml-2">
            <Tabs
              label="View"
              value={view}
              options={VIEWS}
              onChange={(next) => setParams({ view: next }, { replace: true })}
            />
          </div>
          {view !== 'completed' && view !== 'overdue' && (
            <QuickAdd defaults={view === 'today' ? { due_date: today() } : undefined} />
          )}
          {current.error && <Problem error={current.error} retry={() => current.refetch()} />}
          {view === 'board' && tasks.data ? (
            <div className="mt-5">
              <Board tasks={tasks.data} />
            </div>
          ) : (
            groups.map((group) => (
              <section key={group.title} className="mt-6">
                <h2
                  className={cx(
                    'mb-1 border-b border-line pb-1.5 text-[13px] font-semibold',
                    group.title === 'Overdue' && 'text-danger',
                  )}
                >
                  {group.title}{' '}
                  <span className="ml-1 font-normal text-faint">{group.tasks.length}</span>
                </h2>
                <ul className="-mx-2">
                  {group.tasks.map((task) => (
                    <TaskRow key={task.id} task={task} />
                  ))}
                </ul>
              </section>
            ))
          )}
          {current.data && view !== 'board' && !groups.length && <Empty title={NOTHING[view]} />}
        </div>
      </div>
    </>
  )
}
