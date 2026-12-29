import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Download, Ellipsis, FileUp, Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router'

import { Tabs } from '@/components/fields'
import { Button, IconButton, Menu, Problem } from '@/components/ui'
import { usePreferences } from '@/features/settings/usePreferences'
import { useActiveTasks } from '@/features/tasks/useTasks'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { EventInput, Occurrence } from '@/types'
import { addDays, fromIso, startOfWeek, today } from '@/utils/dates'

import { EventDialog, ScopeDialog, type EventDraft } from './EventDialog'
import { MonthGrid } from './MonthGrid'
import { TimeGrid } from './TimeGrid'
import { useEventActions, useEvents } from './useCalendar'

const VIEWS = { month: 'Month', week: 'Week', day: 'Day' }
type View = keyof typeof VIEWS

export function CalendarPage() {
  const [params, setParams] = useSearchParams()
  const { data: preferences } = usePreferences()
  const monday = preferences?.week_start !== 'sunday'
  const requested = params.get('view') as View
  const view: View = requested in VIEWS ? requested : 'month'
  const asked = params.get('date') ?? ''
  const date = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today()
  const show = (next: { view?: View; date?: string }) =>
    setParams({ view, date, ...next }, { replace: true })

  const first =
    view === 'month'
      ? startOfWeek(`${date.slice(0, 7)}-01`, monday)
      : view === 'week'
        ? startOfWeek(date, monday)
        : date
  const days = Array.from({ length: view === 'month' ? 42 : view === 'week' ? 7 : 1 }, (_, i) =>
    addDays(first, i),
  )
  const events = useEvents(days[0]!, days.at(-1)!)
  const { data: tasks = [] } = useActiveTasks()
  const { update, create } = useEventActions()
  const [draft, setDraft] = useState<EventDraft | null>(null)
  const [moving, setMoving] = useState<{
    event: Occurrence
    change: EventInput
    days: number
  } | null>(null)

  const step = (direction: number) => {
    if (view !== 'month')
      return show({ date: addDays(date, direction * (view === 'week' ? 7 : 1)) })
    const d = fromIso(date)
    const target = new Date(d.getFullYear(), d.getMonth() + direction, 1)
    show({
      date: `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-01`,
    })
  }
  const onMove = (event: Occurrence, change: EventInput, shifted: number) =>
    event.recurrence
      ? setMoving({ event, change, days: shifted })
      : update.mutate({ event, change, scope: 'all' })
  const openEvent = (event: Occurrence) => setDraft({ ...event, event })
  const draftAt = (start: Date): EventDraft => ({
    all_day: false,
    starts_at: start.toISOString(),
    ends_at: new Date(start.getTime() + 3_600_000).toISOString(),
  })
  const newEvent = (start: Date) => setDraft(draftAt(start))
  // “New event” is part of the address, so it can be asked for from anywhere.
  const asking = params.has('new')
  const nextFreeHour = () => {
    const start = fromIso(date)
    start.setHours(date === today() ? Math.min(new Date().getHours() + 1, 22) : 9)
    return start
  }
  const heading = fromIso(view === 'week' ? addDays(first, 3) : date).toLocaleDateString(
    undefined,
    view === 'day'
      ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
      : { month: 'long', year: 'numeric' },
  )

  return (
    <>
      <TopBar
        current={heading}
        heading
        actions={
          <>
            <Tabs label="View" value={view} options={VIEWS} onChange={(v) => show({ view: v })} />
            <Button
              variant="primary"
              className="mx-2"
              onClick={() => setParams({ view, date, new: '1' }, { replace: true })}
            >
              <Plus size={14} /> New event
            </Button>
            <CalendarMenu />
          </>
        }
      >
        <IconButton icon={ChevronLeft} label="Previous" onClick={() => step(-1)} />
        <IconButton icon={ChevronRight} label="Next" onClick={() => step(1)} />
        <Button className="ml-1" onClick={() => show({ date: today() })}>
          Today
        </Button>
      </TopBar>
      {events.error && <Problem error={events.error} retry={() => events.refetch()} />}
      {view === 'month' ? (
        <MonthGrid
          days={days}
          month={date.slice(0, 7)}
          events={events.data ?? []}
          tasks={tasks}
          onMove={onMove}
          onOpen={openEvent}
          onDay={(d) => show({ view: 'day', date: d })}
          onCreate={(d) => {
            const start = fromIso(d)
            start.setHours(9)
            newEvent(start)
          }}
        />
      ) : (
        <TimeGrid
          days={days}
          monday={monday}
          onPick={(d) => show({ date: d })}
          events={events.data ?? []}
          tasks={tasks}
          onMove={onMove}
          onOpen={openEvent}
          onDay={(d) => show({ view: 'day', date: d })}
          onCreate={newEvent}
          onBlock={(task, start) =>
            create.mutate({
              title: task.title,
              task_id: task.id,
              starts_at: start.toISOString(),
              ends_at: new Date(
                start.getTime() + (task.estimate_minutes ?? 60) * 60_000,
              ).toISOString(),
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            })
          }
        />
      )}
      {(draft || asking) && (
        <EventDialog
          draft={draft ?? draftAt(nextFreeHour())}
          onClose={() => {
            setDraft(null)
            if (asking) show({})
          }}
        />
      )}
      {moving && (
        <ScopeDialog
          verb="Change"
          allowAll={!moving.days || !moving.event.recurrence?.includes('BYDAY')}
          onPick={(scope) => {
            update.mutate({ event: moving.event, change: moving.change, scope })
            setMoving(null)
          }}
          onClose={() => setMoving(null)}
        />
      )}
    </>
  )
}

function CalendarMenu() {
  const input = useRef<HTMLInputElement>(null)
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const load = useMutation({
    mutationFn: api.importCalendar,
    onSuccess: ({ added, updated, skipped }) => {
      void client.invalidateQueries({ queryKey: ['events'] })
      const parts = [
        `${added} added`,
        updated && `${updated} updated`,
        skipped && `${skipped} skipped`,
      ]
      toast(`Calendar imported: ${parts.filter(Boolean).join(', ')}`)
    },
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  return (
    <>
      <Menu
        align="end"
        trigger={<IconButton icon={Ellipsis} label="Calendar actions" tip={false} />}
        items={[
          {
            label: 'Import calendar file (.ics)',
            icon: FileUp,
            onSelect: () => input.current?.click(),
          },
          {
            label: 'Export calendar (.ics)',
            icon: Download,
            onSelect: () => {
              const link = document.createElement('a')
              link.href = '/api/v1/calendar/export.ics'
              link.download = 'orbit.ics'
              link.click()
            },
          },
        ]}
      />
      <input
        ref={input}
        type="file"
        accept=".ics,text/calendar"
        aria-label="Calendar file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) load.mutate(file)
          e.target.value = ''
        }}
      />
    </>
  )
}
