import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { useEventActions } from '@/features/calendar/useCalendar'
import { api } from '@/services/api'
import type { Task } from '@/types'

const when = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
})

/** Offers gaps in the calendar for the task. Picking one adds an event for it. */
export function FindTime({ task }: { task: Task }) {
  const [open, setOpen] = useState(false)
  const { create } = useEventActions()
  const times = useQuery({
    queryKey: ['tasks', 'free-times', task.id, task.estimate_minutes, task.due_date],
    queryFn: () => api.freeTimes(task.id),
    enabled: open,
    staleTime: 0,
  })
  if (!open) {
    return (
      <button type="button" className="quiet text-faint" onClick={() => setOpen(true)}>
        Find a time
      </button>
    )
  }
  if (times.error) return <p className="text-[13px] text-danger">{times.error.message}</p>
  if (!times.data) return null
  if (!times.data.length) {
    return <p className="text-[13px] text-faint">Nothing free between 9 and 18 before it is due.</p>
  }
  return (
    <div className="flex flex-wrap gap-1 py-1">
      {times.data.map((time) => (
        <button
          key={time.starts_at}
          type="button"
          disabled={create.isPending}
          onClick={() =>
            create.mutate(
              { ...time, title: task.title, all_day: false, task_id: task.id },
              { onSuccess: () => setOpen(false) },
            )
          }
          className="rounded-md px-2 py-1 text-xs shadow-lift hover:bg-hover"
        >
          {when.format(new Date(time.starts_at))}
        </button>
      ))}
      <p className="w-full text-xs text-faint">
        {task.estimate_minutes
          ? 'Free for the time you estimated.'
          : 'Free for an hour. Add an estimate to change that.'}
      </p>
    </div>
  )
}
