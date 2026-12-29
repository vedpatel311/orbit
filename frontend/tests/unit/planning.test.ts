import { expect, test } from 'vitest'

import { layoutDay, moveSeries } from '@/features/calendar/useCalendar'
import { groupTasks } from '@/features/tasks/TasksPage'
import type { Task } from '@/types'
import { addDays, daysBetween, dueLabel, shiftLocal } from '@/utils/dates'

const task = (title: string, due_date: string | null, extra: Partial<Task> = {}) =>
  ({
    id: title,
    title,
    due_date,
    status: 'todo',
    priority: 0,
    position: 0,
    start_date: null,
    parent_id: null,
    ...extra,
  }) as Task

test('date arithmetic crosses months and leap days', () => {
  expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
  expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
  expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31)
  expect(dueLabel('2026-03-02', '2026-03-01')).toBe('Tomorrow')
  const nine = new Date(2026, 2, 7, 9).toISOString()
  expect(new Date(shiftLocal(nine, 2, 30))).toEqual(new Date(2026, 2, 9, 9, 30))
})

test('tasks fall into the right groups, most urgent first', () => {
  const now = '2026-06-10'
  const tasks = [
    task('later', '2026-06-20'),
    task('today low', now),
    task('today high', now, { priority: 3 }),
    task('late', '2026-06-01'),
    task('done', now, { status: 'done' }),
    task('begun', '2026-06-30', { start_date: '2026-06-09' }),
    task('someday', null),
  ]
  const titles = (view: 'all' | 'today' | 'overdue') =>
    groupTasks(tasks, view, now).map((g) => [g.title, ...g.tasks.map((t) => t.title)])
  expect(titles('today')).toEqual([
    ['Overdue', 'late'],
    ['Due today', 'today high', 'today low'],
    ['Started', 'begun'],
  ])
  expect(titles('overdue')).toEqual([['Overdue', 'late']])
  expect(titles('all').at(-1)).toEqual(['No date', 'someday'])
})

test('overlapping events share the width, separate ones do not', () => {
  const placed = layoutDay([
    { start: 0, end: 60 },
    { start: 30, end: 90 },
    { start: 60, end: 120 },
    { start: 200, end: 260 },
  ])
  expect(placed.map((p) => [p.column, p.columns])).toEqual([
    [0, 2],
    [1, 2],
    [0, 2],
    [0, 1],
  ])
})

test('moving one repeat carries the difference to the whole series', () => {
  const at = (day: number, hour: number) => new Date(2026, 5, day, hour).toISOString()
  const event = (day: number) => ({ all_day: false, start_date: null, starts_at: at(day, 9) })
  const change = { starts_at: at(16, 11), ends_at: at(16, 12) }
  expect(moveSeries(event(1), event(15), change)).toEqual({
    starts_at: at(2, 11),
    ends_at: at(2, 12),
  })
})
