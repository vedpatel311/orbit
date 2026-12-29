import { useMutation } from '@tanstack/react-query'
import { CornerDownLeft, FileUp, Plus, SlidersHorizontal } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'

import { OrbitRing } from '@/components/OrbitRing'
import { PageIcon } from '@/components/PageIcon'
import { Button, Empty, IconButton, Problem } from '@/components/ui'
import { useEventColor, useEvents } from '@/features/calendar/useCalendar'
import { usePageActions, usePages } from '@/features/pages/usePages'
import { progressText } from '@/features/projects/ProjectsPage'
import { usePreferences, useUpdatePreferences } from '@/features/settings/usePreferences'
import { TaskRow } from '@/features/tasks/TaskRow'
import { byUrgency } from '@/features/tasks/TasksPage'
import { useActiveTasks, useProjects } from '@/features/tasks/useTasks'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { HomeSection, Occurrence, PageSummary } from '@/types'
import { pageTitle, timeAgo } from '@/utils'
import { addDays, dueLabel, formatTime, today } from '@/utils/dates'
import { useNow } from '@/utils/useNow'

import { DayOrbit } from './DayOrbit'

function greeting(hour: number) {
  if (hour < 5) return 'Good night'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

const SECTIONS: Record<HomeSection, string> = {
  today: 'Today',
  deadlines: 'Coming up',
  projects: 'Active projects',
  recent: 'Recently opened',
  favourites: 'Favourites',
}

export function HomePage() {
  const { data: preferences } = usePreferences()
  const pages = usePages()
  const { create } = usePageActions()
  const now = useNow()
  const day = today()
  const { data: events = [] } = useEvents(day, day)
  const colorOf = useEventColor()
  const recent = (pages.data ?? [])
    .filter((p) => p.last_opened_at)
    .sort((a, b) => b.last_opened_at!.localeCompare(a.last_opened_at!))
    .slice(0, 8)
  const favorites = (pages.data ?? []).filter((p) => p.is_favorite).slice(0, 8)
  const name = preferences?.display_name
  const hidden = preferences?.home_hidden ?? []

  const content: Record<HomeSection, ReactNode> = {
    today: <Today />,
    deadlines: <Deadlines />,
    projects: <ActiveProjects />,
    recent: (
      <PageList pages={recent} when>
        <Empty title="Nothing opened yet">
          <p>Pages you open will be listed here.</p>
          <div className="mt-3 flex gap-2">
            <Button onClick={() => create.mutate(null)}>
              <Plus size={14} /> New page
            </Button>
            <ImportButton />
          </div>
        </Empty>
      </PageList>
    ),
    favourites: (
      <PageList pages={favorites}>
        <Empty title="No favourites yet">
          Use the star at the top of a page to keep it here and in the sidebar.
        </Empty>
      </PageList>
    ),
  }

  const show = (keys: HomeSection[]) =>
    keys
      .filter((key) => !hidden.includes(key))
      .map((key) => (
        <section key={key} aria-label={SECTIONS[key]} className="mb-9 min-w-0">
          <h2 className="mb-1.5 text-[13px] font-semibold">{SECTIONS[key]}</h2>
          {content[key]}
        </section>
      ))

  return (
    <>
      <TopBar current="Home" actions={<Customise hidden={hidden} />} />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-8 pt-8 pb-16">
          <div className="flex items-center gap-12">
            <div className="min-w-0 flex-1">
              <p className="text-soft">
                {now.toLocaleDateString(undefined, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}
              </p>
              <h1 className="mt-0.5 text-[30px] leading-tight font-semibold tracking-[-0.025em]">
                {greeting(now.getHours())}
                {name && `, ${name}`}
              </h1>
              <Summary events={events} />
              <QuickCapture />
            </div>
            <div className="max-lg:hidden">
              <DayOrbit now={now} events={events} colorOf={colorOf} />
            </div>
          </div>
          {pages.error ? (
            <Problem error={pages.error} retry={() => pages.refetch()} />
          ) : (
            pages.data && (
              <div className="mt-10 grid gap-x-14 lg:grid-cols-[1.5fr_1fr]">
                <div className="min-w-0">{show(['today', 'deadlines'])}</div>
                <div className="min-w-0">{show(['projects', 'recent', 'favourites'])}</div>
              </div>
            )
          )}
        </div>
      </div>
    </>
  )
}

/** The day in a sentence, counted from what is stored. */
function Summary({ events }: { events: Occurrence[] }) {
  const { data: tasks } = useActiveTasks()
  if (!tasks) return null
  const day = today()
  const open = tasks.filter((t) => t.status !== 'done' && !t.parent_id && t.due_date)
  const due = open.filter((t) => t.due_date === day).length
  const late = open.filter((t) => t.due_date! < day).length
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
  const parts = [
    events.length > 0 && `${count(events.length, 'event')} today`,
    due > 0 && `${count(due, 'task')} due`,
    late > 0 && `${late} overdue`,
  ].filter(Boolean)
  return (
    <p className="mt-1 text-[15px] text-soft">
      {parts.length ? `${parts.join(', ')}.` : 'Nothing is due today.'}
    </p>
  )
}

function Customise({ hidden }: { hidden: HomeSection[] }) {
  const update = useUpdatePreferences()
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <IconButton icon={SlidersHorizontal} label="Choose sections" tip={false} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={4}
          className="animate-pop z-50 w-52 rounded-lg bg-raised p-1.5 shadow-pop"
        >
          {(Object.entries(SECTIONS) as [HomeSection, string][]).map(([key, label]) => (
            <label
              key={key}
              className="flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] hover:bg-hover"
            >
              <input
                type="checkbox"
                className="accent-accent"
                checked={!hidden.includes(key)}
                onChange={(e) =>
                  update.mutate({
                    home_hidden: e.target.checked
                      ? hidden.filter((k) => k !== key)
                      : [...hidden, key],
                  })
                }
              />
              {label}
            </label>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function Today() {
  const colorOf = useEventColor()
  const { data: tasks } = useActiveTasks()
  const day = today()
  const { data: events = [] } = useEvents(day, day)
  if (!tasks) return null
  const due = tasks
    .filter((t) => t.status !== 'done' && !t.parent_id && t.due_date && t.due_date <= day)
    .sort(byUrgency)
  if (!due.length && !events.length) return <Empty title="Nothing planned for today" />
  return (
    <>
      <ul>
        {events.map((e) => (
          <li key={e.id + e.occurrence} data-color={colorOf(e)}>
            <Link
              to={`/calendar?view=day&date=${day}`}
              className="-mx-2 flex h-9 items-center gap-3 rounded-md px-2 text-[13.5px] hover:bg-hover"
            >
              <span className="flex w-[17px] justify-center">
                <span className="h-4 w-[3px] rounded-full bg-tint" />
              </span>
              <span className="min-w-0 flex-1 truncate">{e.title}</span>
              <span className="text-xs text-faint tabular-nums">
                {e.all_day ? 'All day' : `${formatTime(e.starts_at!)} to ${formatTime(e.ends_at!)}`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <ul>
        {due.slice(0, 8).map((t) => (
          <TaskRow key={t.id} task={t} />
        ))}
      </ul>
      {due.length > 8 && (
        <Link to="/tasks?view=today" className="text-[13px] text-faint hover:text-ink">
          {due.length - 8} more
        </Link>
      )}
    </>
  )
}

function Deadlines() {
  const { data: tasks } = useActiveTasks()
  if (!tasks) return null
  const day = today()
  const soon = tasks
    .filter((t) => t.status !== 'done' && !t.parent_id && t.due_date)
    .filter((t) => t.due_date! > day && t.due_date! <= addDays(day, 14))
    .sort(byUrgency)
    .slice(0, 8)
  if (!soon.length) return <Empty title="No deadlines in the next two weeks" />
  return (
    <ul>
      {soon.map((t) => (
        <TaskRow key={t.id} task={t} />
      ))}
    </ul>
  )
}

function ActiveProjects() {
  const { data: projects } = useProjects()
  if (!projects) return null
  const active = projects.filter((p) => p.status === 'active').slice(0, 6)
  if (!active.length) {
    return (
      <Empty title="No active projects">
        <Link to="/projects" className="underline underline-offset-2">
          Open Projects
        </Link>{' '}
        to start one.
      </Empty>
    )
  }
  return (
    <ul>
      {active.map((p) => (
        <li key={p.id}>
          <Link
            to={`/projects/${p.id}`}
            className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 hover:bg-hover"
          >
            <OrbitRing value={p.progress} color={p.color} size={30} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">{p.name}</span>
              <span className="block truncate text-xs text-faint">{progressText(p)}</span>
            </span>
            {p.due_date && <span className="text-xs text-faint">{dueLabel(p.due_date)}</span>}
          </Link>
        </li>
      ))}
    </ul>
  )
}

function QuickCapture() {
  const [text, setText] = useState('')
  const { refresh } = usePageActions()
  const toast = useUi((s) => s.toast)
  const navigate = useNavigate()
  const save = useMutation({
    mutationFn: (note: string) => {
      const [first = '', ...rest] = note.trim().split('\n')
      const title = first.length > 80 ? `${first.slice(0, 80).trimEnd()}…` : first
      const lines = first.length > 80 ? [first, ...rest] : rest
      const content = lines
        .filter((line) => line.trim())
        .map((line) => ({
          id: crypto.randomUUID(),
          type: 'paragraph',
          props: {},
          content: [{ type: 'text', text: line, styles: {} }],
          children: [],
        }))
      return api.createPage({ title, content })
    },
    onSuccess: (page) => {
      setText('')
      refresh()
      toast(`Saved “${pageTitle(page)}”`, {
        action: { label: 'Open', run: () => navigate(`/pages/${page.id}`) },
      })
    },
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  const submit = () => text.trim() && !save.isPending && save.mutate(text)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      className="mt-5 flex items-end rounded-lg bg-raised shadow-lift transition-shadow focus-within:shadow-pop"
    >
      <textarea
        aria-label="Quick capture"
        rows={1}
        placeholder="Write down a thought. The first line becomes the title."
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            submit()
          }
        }}
        className="field-sizing-content max-h-60 flex-1 resize-none bg-transparent px-4 py-3 outline-none placeholder:text-faint"
      />
      <button
        type="submit"
        aria-label="Save note"
        disabled={!text.trim() || save.isPending}
        className="m-2 rounded-md p-1.5 text-accent hover:bg-hover disabled:text-faint disabled:opacity-50"
      >
        <CornerDownLeft size={16} />
      </button>
    </form>
  )
}

function ImportButton() {
  const { refresh } = usePageActions()
  const toast = useUi((s) => s.toast)
  const navigate = useNavigate()
  const load = async (file: File) => {
    try {
      const page = await api.importMarkdown(await file.text(), file.name.replace(/\.\w+$/, ''))
      refresh()
      navigate(`/pages/${page.id}`)
    } catch (error) {
      toast((error as Error).message, { tone: 'error' })
    }
  }
  return (
    <label className="inline-flex h-7.5 items-center gap-1.5 rounded-md bg-raised px-2.5 text-[13px] font-medium text-ink shadow-lift focus-within:outline-2 hover:bg-hover">
      <FileUp size={14} /> Import Markdown
      <input
        type="file"
        accept=".md,.markdown,.txt"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void load(file)
          e.target.value = ''
        }}
      />
    </label>
  )
}

function PageList({
  pages,
  when,
  children,
}: {
  pages: PageSummary[]
  when?: boolean
  children: ReactNode
}) {
  if (!pages.length) return children
  return (
    <ul className="-mx-2 mt-1">
      {pages.map((p) => (
        <li key={p.id}>
          <Link
            to={`/pages/${p.id}`}
            className="flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] hover:bg-hover"
          >
            <PageIcon name={p.icon} />
            <span className="flex-1 truncate">{pageTitle(p)}</span>
            {when && <span className="text-xs text-faint">{timeAgo(p.last_opened_at!)}</span>}
          </Link>
        </li>
      ))}
    </ul>
  )
}
