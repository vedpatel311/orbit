import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { useEffect, useRef, useState } from 'react'

import { useOpenTask, useProjects } from '@/features/tasks/useTasks'
import { byUrgency } from '@/features/tasks/TasksPage'
import type { EventInput, Occurrence, ProjectColor, Task } from '@/types'
import { cx } from '@/utils'
import { formatMinutes, formatTime, fromIso, today } from '@/utils/dates'
import { useNow } from '@/utils/useNow'

import { MiniMonth } from './MiniMonth'
import { onDay, shiftEvent } from './MonthGrid'
import { layoutDay, useEventColor } from './useCalendar'

const HOUR = 48
const SNAP = 15
type Dragged = { kind: 'event'; event: Occurrence } | { kind: 'task'; task: Task }

export function TimeGrid({
  days,
  monday,
  onPick,
  events,
  tasks,
  onMove,
  onOpen,
  onDay: showDay,
  onCreate,
  onBlock,
}: {
  days: string[]
  monday: boolean
  onPick: (day: string) => void
  events: Occurrence[]
  tasks: Task[]
  onMove: (event: Occurrence, change: EventInput, days: number) => void
  onOpen: (event: Occurrence) => void
  onDay: (day: string) => void
  onCreate: (start: Date) => void
  onBlock: (task: Task, start: Date) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const columns = useRef<HTMLDivElement>(null)
  const pointer = useRef({ x: 0, y: 0 })
  const [dragged, setDragged] = useState<Dragged | null>(null)
  const { open } = useOpenTask()
  const { data: projects = [] } = useProjects()
  const eventColor = useEventColor()
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  useEffect(() => {
    scroller.current?.scrollTo({ top: 7 * HOUR })
  }, [])

  /** The day and quarter hour under a point on screen, if it is over the grid. */
  const slotAt = (x: number, y: number) => {
    const box = columns.current!.getBoundingClientRect()
    const view = scroller.current!.getBoundingClientRect()
    if (x < box.left || x >= box.right || y < view.top || y >= view.bottom) return null
    const day = days[Math.floor(((x - box.left) / box.width) * days.length)]!
    const minutes = Math.floor((((y - box.top) / HOUR) * 60) / SNAP) * SNAP
    const start = fromIso(day)
    start.setHours(0, Math.max(0, Math.min(minutes, 24 * 60 - SNAP)))
    return start
  }
  const scheduled = new Set(events.map((e) => e.task_id))
  const waiting = tasks
    .filter((t) => t.status !== 'done' && !t.parent_id && !scheduled.has(t.id))
    .sort(byUrgency)
    .slice(0, 30)

  return (
    <DndContext
      sensors={sensors}
      autoScroll={false}
      onDragStart={(e) => setDragged(e.active.data.current as Dragged)}
      onDragCancel={() => setDragged(null)}
      onDragMove={({ activatorEvent, delta }) => {
        const start = activatorEvent as PointerEvent
        pointer.current = { x: start.clientX + delta.x, y: start.clientY + delta.y }
      }}
      onDragEnd={({ delta }) => {
        const item = dragged
        setDragged(null)
        if (item?.kind === 'task') {
          const start = slotAt(pointer.current.x, pointer.current.y)
          if (start) onBlock(item.task, start)
        } else if (item) {
          const width = columns.current!.getBoundingClientRect().width / days.length
          const shift = Math.round(delta.x / width)
          const minutes = Math.round(((delta.y / HOUR) * 60) / SNAP) * SNAP
          if (shift || minutes) onMove(item.event, shiftEvent(item.event, shift, minutes), shift)
        }
      }}
    >
      <div className="flex min-h-0 flex-1">
        <div ref={scroller} className="min-w-0 flex-1 overflow-y-auto">
          <div className="sticky top-0 z-20 flex border-b border-line bg-bg pl-14">
            {days.map((day) => (
              <div key={day} className="min-w-0 flex-1 border-l border-line px-1 pb-1">
                <button
                  type="button"
                  aria-label={fromIso(day).toLocaleDateString(undefined, { dateStyle: 'full' })}
                  onClick={() => showDay(day)}
                  className="my-1 flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-hover"
                >
                  <span className="text-xs text-faint">
                    {fromIso(day).toLocaleDateString(undefined, { weekday: 'short' })}
                  </span>
                  <span
                    className={cx(
                      'flex h-6 min-w-6 items-center justify-center rounded-full text-[15px] font-semibold tabular-nums',
                      day === today() && 'bg-accent text-on-accent',
                    )}
                  >
                    {Number(day.slice(8))}
                  </span>
                </button>
                {events
                  .filter((e) => e.all_day && onDay(e, day))
                  .map((e) => (
                    <button
                      key={e.id + e.occurrence}
                      type="button"
                      data-color={eventColor(e)}
                      onClick={() => onOpen(e)}
                      className="tinted mb-0.5 block h-[21px] w-full truncate rounded-[5px] px-1.5 text-left text-xs font-medium"
                    >
                      {e.title}
                    </button>
                  ))}
                {tasks
                  .filter((t) => t.due_date === day)
                  .slice(0, 3)
                  .map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      data-color={projects.find((p) => p.id === t.project_id)?.color}
                      onClick={() => open(t.id)}
                      className={cx(
                        'block h-[21px] w-full truncate rounded-[5px] px-1.5 text-left text-xs hover:bg-hover',
                        t.status === 'done' ? 'text-faint line-through' : 'text-soft',
                      )}
                    >
                      <span className="mr-1.5 inline-block size-2 rounded-full border-[1.5px] border-tint" />
                      {t.title}
                    </button>
                  ))}
              </div>
            ))}
          </div>
          <div className="relative flex" style={{ height: 24 * HOUR }}>
            <div className="w-14 shrink-0">
              {Array.from({ length: 23 }, (_, i) => (
                <span
                  key={i}
                  className="absolute w-12 -translate-y-1/2 text-right text-[11px] text-faint"
                  style={{ top: (i + 1) * HOUR }}
                >
                  {new Date(2024, 0, 1, i + 1).toLocaleTimeString(undefined, { hour: 'numeric' })}
                </span>
              ))}
            </div>
            <div
              ref={columns}
              className="flex flex-1"
              style={{
                backgroundImage: 'linear-gradient(to bottom, var(--line) 1px, transparent 1px)',
                backgroundSize: `100% ${HOUR}px`,
              }}
            >
              {days.map((day) => (
                <DayColumn
                  key={day}
                  day={day}
                  events={events.filter((e) => !e.all_day && onDay(e, day))}
                  onOpen={onOpen}
                  onEmpty={(x, y) => {
                    const start = slotAt(x, y)
                    if (start) onCreate(start)
                  }}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="w-58 shrink-0 overflow-y-auto border-l border-line p-3 max-lg:hidden">
          <MiniMonth days={days} monday={monday} onPick={onPick} />
          {waiting.length > 0 && (
            <aside aria-label="Tasks to schedule">
              <h2 className="pl-1.5 text-[13px] font-semibold">Tasks</h2>
              <p className="mb-2 pl-1.5 text-xs text-faint">
                Drag one into the calendar to set time aside.
              </p>
              {waiting.map((task) => (
                <WaitingTask
                  key={task.id}
                  task={task}
                  color={projects.find((p) => p.id === task.project_id)?.color}
                  onOpen={() => open(task.id)}
                />
              ))}
            </aside>
          )}
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged?.kind === 'task' && (
          <div className="w-44 truncate rounded-md bg-raised px-2 py-1.5 text-xs shadow-pop">
            {dragged.task.title}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

function DayColumn({
  day,
  events,
  onOpen,
  onEmpty,
}: {
  day: string
  events: Occurrence[]
  onOpen: (event: Occurrence) => void
  onEmpty: (x: number, y: number) => void
}) {
  const midnight = fromIso(day).getTime()
  const minutes = (iso: string) => {
    const d = new Date(iso)
    if (d.getTime() < midnight) return 0
    const next = new Date(midnight)
    next.setDate(next.getDate() + 1)
    return d >= next ? 24 * 60 : d.getHours() * 60 + d.getMinutes()
  }
  const placed = layoutDay(
    events.map((event) => {
      const start = minutes(event.starts_at!)
      return { event, start, end: Math.max(minutes(event.ends_at!), start + 20) }
    }),
  )
  const eventColor = useEventColor()
  const now = useNow()
  const weekend = [0, 6].includes(fromIso(day).getDay())
  return (
    <div
      data-day={day}
      onClick={(e) => e.target === e.currentTarget && onEmpty(e.clientX, e.clientY)}
      className={cx(
        'relative min-w-0 flex-1 border-l border-line',
        day === today() ? 'bg-accent/[0.045]' : weekend && 'bg-ink/[0.025]',
      )}
    >
      {placed.map(({ item, column, columns }) => (
        <Block
          key={item.event.id + item.event.occurrence}
          id={`${item.event.id}|${item.event.occurrence}|${day}`}
          event={item.event}
          color={eventColor(item.event)}
          short={item.end - item.start < 40}
          onOpen={() => onOpen(item.event)}
          style={{
            paddingBlock: item.end - item.start < 60 ? 2 : 5,
            top: (item.start / 60) * HOUR,
            height: ((item.end - item.start) / 60) * HOUR - 2,
            left: `${(column / columns) * 100}%`,
            width: `calc(${100 / columns}% - 3px)`,
          }}
        />
      ))}
      {day === today() && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 z-10 h-0.5 -translate-y-1/2 bg-accent before:absolute before:top-1/2 before:-left-1 before:size-2 before:-translate-y-1/2 before:rounded-full before:bg-accent"
          style={{ top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR }}
        />
      )}
    </div>
  )
}

function Block({
  id,
  event,
  color,
  short,
  style,
  onOpen,
}: {
  id: string
  event: Occurrence
  color?: ProjectColor
  /** Too little height for the time as well. */
  short: boolean
  style: React.CSSProperties
  onOpen: () => void
}) {
  const { setNodeRef, listeners, transform, isDragging } = useDraggable({
    id,
    data: { kind: 'event', event } satisfies Dragged,
  })
  const y = transform ? Math.round(transform.y / (HOUR / 4)) * (HOUR / 4) : 0
  return (
    <button
      type="button"
      ref={setNodeRef}
      data-color={color}
      {...listeners}
      onClick={onOpen}
      style={{ ...style, transform: transform ? `translate(${transform.x}px, ${y}px)` : undefined }}
      className={cx(
        'tinted absolute ml-px flex flex-col overflow-hidden rounded-[6px] pr-1.5 pl-2.5 text-left text-xs leading-tight transition-shadow before:absolute before:inset-y-1 before:left-1 before:w-[3px] before:rounded-full before:bg-tint hover:shadow-lift',
        isDragging && 'z-20 shadow-pop',
      )}
    >
      <span className="block shrink-0 truncate font-medium">{event.title}</span>
      <span className={cx('block truncate text-soft', short && 'hidden')}>
        {formatTime(event.starts_at!)}
        {event.location && `, ${event.location}`}
      </span>
    </button>
  )
}

function WaitingTask({
  task,
  color,
  onOpen,
}: {
  task: Task
  color?: ProjectColor
  onOpen: () => void
}) {
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: `task-${task.id}`,
    data: { kind: 'task', task } satisfies Dragged,
  })
  return (
    <button
      type="button"
      ref={setNodeRef}
      data-color={color}
      {...listeners}
      onClick={onOpen}
      className={cx(
        'mb-1 flex w-full items-baseline gap-2 rounded-md px-1.5 py-1.5 text-left text-[12.5px] leading-snug hover:bg-hover',
        isDragging && 'opacity-40',
      )}
    >
      <span className="size-2 shrink-0 rounded-full border-[1.5px] border-tint" />
      <span className="min-w-0 flex-1 break-words">{task.title}</span>
      {task.estimate_minutes && (
        <span className="text-faint">{formatMinutes(task.estimate_minutes)}</span>
      )}
    </button>
  )
}
