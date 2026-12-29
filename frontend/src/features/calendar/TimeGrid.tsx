import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { useEffect, useRef, useState } from 'react'

import { useOpenTask } from '@/features/tasks/useTasks'
import { byUrgency } from '@/features/tasks/TasksPage'
import type { EventInput, Occurrence, Task } from '@/types'
import { cx } from '@/utils'
import { formatMinutes, formatTime, fromIso, today } from '@/utils/dates'

import { onDay, shiftEvent } from './MonthGrid'
import { layoutDay } from './useCalendar'

const HOUR = 48
const SNAP = 15
type Dragged = { kind: 'event'; event: Occurrence } | { kind: 'task'; task: Task }

export function TimeGrid({
  days,
  events,
  tasks,
  onMove,
  onOpen,
  onDay: showDay,
  onCreate,
  onBlock,
}: {
  days: string[]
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
      <div className="flex min-h-0 flex-1 border-t border-line">
        <div ref={scroller} className="min-w-0 flex-1 overflow-y-auto">
          <div className="sticky top-0 z-20 flex border-b border-line bg-bg pl-14">
            {days.map((day) => (
              <div key={day} className="min-w-0 flex-1 border-l border-line px-1 pb-1">
                <button
                  type="button"
                  onClick={() => showDay(day)}
                  className={cx(
                    'my-1 rounded px-1 text-xs hover:bg-hover',
                    day === today() ? 'font-semibold text-accent' : 'text-faint',
                  )}
                >
                  {fromIso(day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}
                </button>
                {events
                  .filter((e) => e.all_day && onDay(e, day))
                  .map((e) => (
                    <button
                      key={e.id + e.occurrence}
                      type="button"
                      onClick={() => onOpen(e)}
                      className="mb-0.5 block h-5 w-full truncate rounded bg-accent-soft px-1.5 text-left text-xs"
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
                      onClick={() => open(t.id)}
                      className={cx(
                        'block h-5 w-full truncate rounded px-1.5 text-left text-xs hover:bg-hover',
                        t.status === 'done' ? 'text-faint line-through' : 'text-soft',
                      )}
                    >
                      <span className="mr-1.5 inline-block size-2 rounded-full border border-current" />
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
        {waiting.length > 0 && (
          <aside
            aria-label="Tasks to schedule"
            className="w-52 shrink-0 overflow-y-auto border-l border-line bg-side p-3 max-lg:hidden"
          >
            <h2 className="text-[13px] font-semibold">Tasks</h2>
            <p className="mb-2 text-xs text-faint">Drag one into the calendar to set time aside.</p>
            {waiting.map((task) => (
              <WaitingTask key={task.id} task={task} onOpen={() => open(task.id)} />
            ))}
          </aside>
        )}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged?.kind === 'task' && (
          <div className="w-44 truncate rounded-md border border-accent bg-raised px-2 py-1 text-xs shadow-pop">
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
  const now = new Date()
  return (
    <div
      data-day={day}
      onClick={(e) => e.target === e.currentTarget && onEmpty(e.clientX, e.clientY)}
      className="relative min-w-0 flex-1 border-l border-line"
    >
      {placed.map(({ item, column, columns }) => (
        <Block
          key={item.event.id + item.event.occurrence}
          id={`${item.event.id}|${item.event.occurrence}|${day}`}
          event={item.event}
          onOpen={() => onOpen(item.event)}
          style={{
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
          className="pointer-events-none absolute inset-x-0 z-10 h-px bg-danger"
          style={{ top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR }}
        />
      )}
    </div>
  )
}

function Block({
  id,
  event,
  style,
  onOpen,
}: {
  id: string
  event: Occurrence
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
      {...listeners}
      onClick={onOpen}
      style={{ ...style, transform: transform ? `translate(${transform.x}px, ${y}px)` : undefined }}
      className={cx(
        'absolute ml-px flex flex-col overflow-hidden rounded-[5px] border-l-[3px] border-accent bg-accent-soft px-1.5 py-0.5 text-left text-xs',
        isDragging && 'z-20 shadow-pop',
      )}
    >
      <span className="block truncate font-medium">{event.title}</span>
      <span className="block truncate text-soft">
        {formatTime(event.starts_at!)}
        {event.location && `, ${event.location}`}
      </span>
    </button>
  )
}

function WaitingTask({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: `task-${task.id}`,
    data: { kind: 'task', task } satisfies Dragged,
  })
  return (
    <button
      type="button"
      ref={setNodeRef}
      {...listeners}
      onClick={onOpen}
      className={cx(
        'mb-1.5 block w-full rounded-md border border-line bg-raised px-2 py-1.5 text-left text-xs hover:border-faint/60',
        isDragging && 'opacity-40',
      )}
    >
      {task.title}
      {task.estimate_minutes && (
        <span className="text-faint"> {formatMinutes(task.estimate_minutes)}</span>
      )}
    </button>
  )
}
