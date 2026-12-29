import { useState, type ReactNode } from 'react'

import { inputClass, RepeatSelect } from '@/components/fields'
import { Button, Dialog } from '@/components/ui'
import type { EventInput, Occurrence } from '@/types'
import { cx } from '@/utils'
import { addDays, today, toIso } from '@/utils/dates'

import { useEventActions, type Scope } from './useCalendar'

/** Asked whenever a change could mean one date or the whole series. */
export function ScopeDialog({
  verb,
  allowAll = true,
  onPick,
  onClose,
}: {
  verb: 'Change' | 'Delete'
  allowAll?: boolean
  onPick: (scope: Scope) => void
  onClose: () => void
}) {
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${verb} a repeating event`}
      description={
        allowAll
          ? undefined
          : 'This event repeats on fixed weekdays, so only this one can move to another day.'
      }
    >
      <div className="flex justify-end gap-2">
        <Button onClick={() => onPick('one')}>Only this one</Button>
        {allowAll && (
          <Button variant="primary" onClick={() => onPick('all')}>
            The whole series
          </Button>
        )}
      </div>
    </Dialog>
  )
}

const timeOf = (iso: string) => {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const join = (date: string, time: string) => new Date(`${date}T${time}`)

export type EventDraft = EventInput & { event?: Occurrence }

export function EventDialog({ draft, onClose }: { draft: EventDraft; onClose: () => void }) {
  const { create, update, remove } = useEventActions()
  const { event } = draft
  const begins = draft.starts_at ?? null
  const [title, setTitle] = useState(draft.title ?? '')
  const [allDay, setAllDay] = useState(draft.all_day ?? false)
  const [from, setFrom] = useState(draft.start_date ?? (begins ? toIso(new Date(begins)) : today()))
  const [to, setTo] = useState(
    draft.end_date ?? (draft.ends_at ? toIso(new Date(draft.ends_at)) : from),
  )
  const [start, setStart] = useState(begins ? timeOf(begins) : '09:00')
  const [end, setEnd] = useState(draft.ends_at ? timeOf(draft.ends_at) : '10:00')
  const [repeat, setRepeat] = useState(draft.recurrence ?? null)
  const [location, setLocation] = useState(draft.location ?? '')
  const [description, setDescription] = useState(draft.description ?? '')
  const [asking, setAsking] = useState<'Change' | 'Delete' | null>(null)

  const complete = !!from && !!to && (allDay || (!!start && !!end))
  const valid =
    complete && !!title.trim() && (allDay ? to >= from : join(to, end) >= join(from, start))

  const values = (): EventInput => ({
    title: title.trim(),
    location,
    description,
    all_day: allDay,
    recurrence: repeat,
    ...(allDay
      ? { start_date: from, end_date: to, starts_at: null, ends_at: null }
      : {
          start_date: null,
          end_date: null,
          starts_at: join(from, start).toISOString(),
          ends_at: join(to, end).toISOString(),
        }),
  })
  const movedDay = event ? from !== (event.start_date ?? toIso(new Date(event.starts_at!))) : false
  const save = (scope: Scope) => {
    const change = values()
    if (event && scope === 'one') delete change.recurrence
    if (event) update.mutate({ event, change, scope })
    else {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
      create.mutate({ ...change, timezone, task_id: draft.task_id })
    }
    onClose()
  }
  const erase = (scope: Scope) => {
    if (event) remove.mutate({ event, scope })
    onClose()
  }
  /** Moving the start carries the end along, keeping the length. */
  const changeFrom = (next: string) => {
    if (next && from && to) {
      const length = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
      setTo(addDays(next, Math.max(0, length)))
    }
    setFrom(next)
  }
  const changeStart = (next: string) => {
    if (next && start && end && from === to) {
      const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
      const moved = Math.min(minutes(next) + Math.max(0, minutes(end) - minutes(start)), 1439)
      setEnd(
        `${String(Math.floor(moved / 60)).padStart(2, '0')}:${String(moved % 60).padStart(2, '0')}`,
      )
    }
    setStart(next)
  }

  if (asking) {
    return (
      <ScopeDialog
        verb={asking}
        allowAll={asking === 'Delete' || !movedDay || !event?.recurrence?.includes('BYDAY')}
        onPick={asking === 'Delete' ? erase : save}
        onClose={() => setAsking(null)}
      />
    )
  }
  return (
    <Dialog open onClose={onClose} title={event ? 'Edit event' : 'New event'}>
      <form
        className="space-y-3 text-[13px]"
        onSubmit={(e) => {
          e.preventDefault()
          if (!valid) return
          if (event?.recurrence) setAsking('Change')
          else save('all')
        }}
      >
        <input
          autoFocus={!event}
          aria-label="Event title"
          placeholder="Title"
          maxLength={300}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={cx(inputClass, 'h-9 w-full text-sm')}
        />
        <Line label="Starts">
          <input
            type="date"
            aria-label="First day"
            value={from}
            onChange={(e) => changeFrom(e.target.value)}
            className={inputClass}
          />
          {!allDay && (
            <input
              type="time"
              aria-label="Start time"
              value={start}
              onChange={(e) => changeStart(e.target.value)}
              className={inputClass}
            />
          )}
        </Line>
        <Line label="Ends">
          <input
            type="date"
            aria-label="Last day"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
            className={inputClass}
          />
          {!allDay && (
            <input
              type="time"
              aria-label="End time"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              className={inputClass}
            />
          )}
        </Line>
        {complete && !valid && title.trim() && (
          <p className="pl-20 text-danger">The end is before the start.</p>
        )}
        <Line label="All day">
          <input
            type="checkbox"
            aria-label="All day"
            checked={allDay}
            onChange={(e) => setAllDay(e.target.checked)}
            className="size-4 accent-accent"
          />
        </Line>
        <Line label="Repeat">
          <RepeatSelect value={repeat} onChange={setRepeat} />
        </Line>
        <Line label="Place">
          <input
            aria-label="Place"
            maxLength={300}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className={cx(inputClass, 'flex-1')}
          />
        </Line>
        <Line label="Notes">
          <textarea
            aria-label="Notes"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className={cx(inputClass, 'h-auto flex-1 py-1.5')}
          />
        </Line>
        <div className="flex gap-2 pt-2">
          {event && (
            <Button
              variant="danger"
              onClick={() => (event.recurrence ? setAsking('Delete') : erase('all'))}
            >
              Delete
            </Button>
          )}
          <span className="flex-1" />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" disabled={!valid}>
            {event ? 'Save' : 'Add event'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <span className="w-[72px] shrink-0 pt-1.5 text-faint">{label}</span>
      <span className="flex min-h-8 flex-1 flex-wrap items-center gap-2">{children}</span>
    </div>
  )
}
