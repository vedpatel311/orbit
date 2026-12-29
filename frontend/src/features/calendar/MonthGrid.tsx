import { DndContext, PointerSensor, useDraggable, useSensor, useSensors } from '@dnd-kit/core'
import { useRef } from 'react'

import { useOpenTask, useProjects, useTaskActions } from '@/features/tasks/useTasks'
import type { EventInput, Occurrence, ProjectColor, Task } from '@/types'
import { cx } from '@/utils'
import { addDays, formatTime, fromIso, shiftLocal, today, toIso } from '@/utils/dates'

import { useEventColor } from './useCalendar'

type Item = { kind: 'event'; event: Occurrence } | { kind: 'task'; task: Task }

export function shiftEvent(event: Occurrence, days: number, minutes = 0): EventInput {
  if (event.all_day)
    return {
      start_date: addDays(event.start_date!, days),
      end_date: addDays(event.end_date!, days),
    }
  const start = shiftLocal(event.starts_at!, days, minutes)
  const length = Date.parse(event.ends_at!) - Date.parse(event.starts_at!)
  return { starts_at: start, ends_at: new Date(Date.parse(start) + length).toISOString() }
}

export function onDay(event: Occurrence, day: string) {
  if (event.all_day) return event.start_date! <= day && event.end_date! >= day
  const first = toIso(new Date(event.starts_at!))
  // An event ending exactly at midnight doesn't reach into the next day.
  const last = toIso(
    new Date(Math.max(Date.parse(event.ends_at!) - 1, Date.parse(event.starts_at!))),
  )
  return first <= day && last >= day
}

const VISIBLE = 4

export function MonthGrid({
  days,
  month,
  events,
  tasks,
  onMove,
  onOpen,
  onDay: showDay,
  onCreate,
}: {
  days: string[]
  month: string
  events: Occurrence[]
  tasks: Task[]
  onMove: (event: Occurrence, change: EventInput, days: number) => void
  onOpen: (event: Occurrence) => void
  onDay: (day: string) => void
  onCreate: (day: string) => void
}) {
  const grid = useRef<HTMLDivElement>(null)
  const { update } = useTaskActions()
  const { open } = useOpenTask()
  const { data: projects = [] } = useProjects()
  const eventColor = useEventColor()
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  return (
    <DndContext
      sensors={sensors}
      onDragEnd={({ active, delta }) => {
        const box = grid.current!.getBoundingClientRect()
        const shift =
          Math.round(delta.x / (box.width / 7)) +
          7 * Math.round(delta.y / (grid.current!.scrollHeight / 6))
        if (!shift) return
        const item = active.data.current as Item
        if (item.kind === 'task')
          update.mutate({ id: item.task.id, due_date: addDays(item.task.due_date!, shift) })
        else onMove(item.event, shiftEvent(item.event, shift), shift)
      }}
    >
      <div className="grid grid-cols-7 border-b border-line text-xs text-faint">
        {days.slice(0, 7).map((d) => (
          <span key={d} className="px-2.5 py-1.5">
            {fromIso(d).toLocaleDateString(undefined, { weekday: 'short' })}
          </span>
        ))}
      </div>
      <div
        ref={grid}
        className="grid min-h-0 flex-1 grid-cols-7 grid-rows-[repeat(6,minmax(114px,1fr))] overflow-y-auto"
      >
        {days.map((day) => {
          const items: Item[] = [
            ...events.filter((e) => onDay(e, day)).map((event): Item => ({ kind: 'event', event })),
            ...tasks
              .filter((t) => t.due_date === day)
              .map((task): Item => ({ kind: 'task', task })),
          ]
          const shown = items.length > VISIBLE ? items.slice(0, VISIBLE - 1) : items
          return (
            <div
              key={day}
              data-day={day}
              onDoubleClick={(e) => e.target === e.currentTarget && onCreate(day)}
              className={cx(
                'min-w-0 overflow-hidden border-b border-line p-1 not-nth-[7n]:border-r nth-[n+36]:border-b-0',
                !day.startsWith(month) && 'bg-side',
              )}
            >
              <button
                type="button"
                aria-label={fromIso(day).toLocaleDateString(undefined, { dateStyle: 'full' })}
                onClick={() => showDay(day)}
                className={cx(
                  'mb-0.5 flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-medium tabular-nums hover:bg-hover',
                  day === today() && 'bg-accent font-semibold text-on-accent hover:bg-accent',
                  !day.startsWith(month) && 'font-normal text-faint',
                )}
              >
                {Number(day.slice(8))}
              </button>
              {shown.map((item) =>
                item.kind === 'event' ? (
                  <Chip
                    key={`${item.event.id}${item.event.occurrence}`}
                    id={`${item.event.id}|${item.event.occurrence}|${day}`}
                    item={item}
                    onClick={() => onOpen(item.event)}
                    color={eventColor(item.event)}
                    className={item.event.all_day ? 'tinted font-medium' : 'hover:bg-hover'}
                  >
                    {!item.event.all_day && (
                      <>
                        <span className="mr-1.5 inline-block h-2.5 w-[3px] rounded-full bg-tint align-[-1px]" />
                        <span className="float-right ml-1 text-faint tabular-nums">
                          {formatTime(item.event.starts_at!).replace(/:00| (?=[AP]M)/g, '')}
                        </span>
                      </>
                    )}
                    {item.event.title}
                  </Chip>
                ) : (
                  <Chip
                    key={item.task.id}
                    id={item.task.id}
                    item={item}
                    onClick={() => open(item.task.id)}
                    color={projects.find((p) => p.id === item.task.project_id)?.color}
                    className={cx(
                      'hover:bg-hover',
                      item.task.status === 'done' ? 'text-faint line-through' : 'text-soft',
                    )}
                  >
                    <span className="mr-1.5 inline-block size-2 rounded-full border-[1.5px] border-tint" />
                    {item.task.title}
                  </Chip>
                ),
              )}
              {items.length > shown.length && (
                <button
                  type="button"
                  className="px-1.5 text-xs text-faint hover:text-ink"
                  onClick={() => showDay(day)}
                >
                  {items.length - shown.length} more
                </button>
              )}
            </div>
          )
        })}
      </div>
    </DndContext>
  )
}

function Chip({
  id,
  item,
  onClick,
  className,
  color,
  children,
}: {
  id: string
  item: Item
  onClick: () => void
  className: string
  color?: ProjectColor
  children: React.ReactNode
}) {
  const { setNodeRef, listeners, transform, isDragging } = useDraggable({ id, data: item })
  return (
    <button
      type="button"
      ref={setNodeRef}
      data-color={color}
      {...listeners}
      onClick={onClick}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      className={cx(
        'mb-px block h-5 w-full truncate rounded-[5px] px-1.5 text-left text-xs leading-5',
        isDragging && 'relative z-10 bg-raised shadow-pop',
        className,
      )}
    >
      {children}
    </button>
  )
}
