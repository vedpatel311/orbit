import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/services/api'
import { useActiveTasks, useProjects } from '@/features/tasks/useTasks'
import { useUi } from '@/stores/ui'
import type { EventInput, Occurrence } from '@/types'
import { addDays, fromIso, shiftLocal } from '@/utils/dates'

export function useEvents(first: string, last: string) {
  return useQuery({
    queryKey: ['events', first, last],
    queryFn: () =>
      api.events({
        first,
        last,
        start: fromIso(first).toISOString(),
        end: fromIso(addDays(last, 1)).toISOString(),
      }),
    placeholderData: (old) => old,
  })
}

export type Scope = 'one' | 'all'

export function useEventActions() {
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const options = {
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['events'] })
      void client.invalidateQueries({ queryKey: ['trash-items'] })
    },
    onError: (error: Error) => toast(error.message, { tone: 'error' }),
  }
  const create = useMutation({ ...options, mutationFn: api.createEvent })
  const update = useMutation({
    ...options,
    mutationFn: async (m: { event: Occurrence; change: EventInput; scope: Scope }) => {
      const { event, change, scope } = m
      if (!event.recurrence) return api.updateEvent(event.id, change)
      if (scope === 'one') return api.updateEvent(event.id, change, event.occurrence)
      // The change is relative to this occurrence, so carry the difference over to the series.
      const series = await api.event(event.id)
      return api.updateEvent(event.id, { ...change, ...moveSeries(series, event, change) })
    },
  })
  const restore = useMutation({
    ...options,
    mutationFn: (m: { id: string; occurrence?: string }) => api.restoreEvent(m.id, m.occurrence),
  })
  const remove = useMutation({
    ...options,
    mutationFn: ({ event, scope }: { event: Occurrence; scope: Scope }) =>
      api.deleteEvent(event.id, event.recurrence && scope === 'one' ? event.occurrence : undefined),
    onSuccess: (_, { event, scope }) => {
      const occurrence = event.recurrence && scope === 'one' ? event.occurrence : undefined
      toast('Event deleted', {
        action: { label: 'Undo', run: () => restore.mutate({ id: event.id, occurrence }) },
      })
    },
  })
  return { create, update, remove }
}

const DAY = 86_400_000

export function moveSeries(
  series: Pick<Occurrence, 'all_day' | 'start_date' | 'starts_at'>,
  occurrence: Pick<Occurrence, 'all_day' | 'start_date' | 'starts_at'>,
  change: EventInput,
): EventInput {
  const allDay = change.all_day ?? occurrence.all_day
  if (allDay !== occurrence.all_day) return {} // The times mean something new: use them as given.
  if (allDay) {
    if (!change.start_date || !change.end_date) return {}
    const days = Math.round(
      (fromIso(change.start_date).getTime() - fromIso(occurrence.start_date!).getTime()) / DAY,
    )
    const length = Math.round(
      (fromIso(change.end_date).getTime() - fromIso(change.start_date).getTime()) / DAY,
    )
    const start = addDays(series.start_date!, days)
    return { start_date: start, end_date: addDays(start, length) }
  }
  if (!change.starts_at || !change.ends_at) return {}
  const from = new Date(occurrence.starts_at!)
  const to = new Date(change.starts_at)
  const days = Math.round(
    (new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime() -
      new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime()) /
      DAY,
  )
  const minutes = to.getHours() * 60 + to.getMinutes() - from.getHours() * 60 - from.getMinutes()
  const start = shiftLocal(series.starts_at!, days, minutes)
  const length = new Date(change.ends_at).getTime() - to.getTime()
  return { starts_at: start, ends_at: new Date(new Date(start).getTime() + length).toISOString() }
}

/** Side-by-side columns for events that overlap within one day. */
export function layoutDay<T extends { start: number; end: number }>(items: T[]) {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end)
  const placed: { item: T; column: number; columns: number }[] = []
  let cluster: typeof placed = []
  let clusterEnd = -Infinity
  const close = () => {
    const columns = Math.max(0, ...cluster.map((c) => c.column + 1))
    cluster.forEach((c) => (c.columns = columns))
    placed.push(...cluster)
    cluster = []
  }
  for (const item of sorted) {
    if (item.start >= clusterEnd) {
      close()
      clusterEnd = -Infinity
    }
    let column = 0
    while (cluster.some((c) => c.column === column && c.item.end > item.start)) column++
    cluster.push({ item, column, columns: 1 })
    clusterEnd = Math.max(clusterEnd, item.end)
  }
  close()
  return placed
}

/** Time set aside for a task takes the colour of the task's project. */
export function useEventColor() {
  const { data: tasks = [] } = useActiveTasks()
  const { data: projects = [] } = useProjects()
  return (event: { task_id: string | null }) => {
    const task = event.task_id && tasks.find((t) => t.id === event.task_id)
    return task ? projects.find((p) => p.id === task.project_id)?.color : undefined
  }
}
