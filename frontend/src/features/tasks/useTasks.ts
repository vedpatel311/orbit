import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useSearchParams } from 'react-router'

import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Task, TaskInput, TaskStatus } from '@/types'
import { dueLabel } from '@/utils/dates'

export const useActiveTasks = () =>
  useQuery({ queryKey: ['tasks', 'active'], queryFn: () => api.tasks({ scope: 'active' }) })

export const useProjects = () => useQuery({ queryKey: ['projects'], queryFn: api.projects })

/** The open task lives in the URL, so it can be shown over any screen and linked to. */
export function useOpenTask() {
  const [params, setParams] = useSearchParams()
  const open = useCallback(
    (id: string | null) =>
      setParams(
        (old) => {
          const next = new URLSearchParams(old)
          if (id) next.set('task', id)
          else next.delete('task')
          return next
        },
        { replace: true },
      ),
    [setParams],
  )
  return { taskId: params.get('task'), open }
}

export function useTaskActions() {
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)

  const refresh = () => {
    for (const key of [
      'tasks',
      'task',
      'projects',
      'project',
      'trash-items',
      'tags',
      'completions',
    ])
      void client.invalidateQueries({ queryKey: [key] })
  }
  const patch = (id: string, change: Partial<Task>) => {
    client.setQueriesData<Task[]>({ queryKey: ['tasks'] }, (old) =>
      old?.map((t) => (t.id === id ? { ...t, ...change } : t)),
    )
    client.setQueryData<Task>(['task', id], (old) => old && { ...old, ...change })
  }
  const options = {
    onSettled: refresh,
    onError: (error: Error) => toast(error.message, { tone: 'error' }),
  }

  const undo = useMutation({ ...options, mutationFn: api.undoCompletion })
  const announce = (task: Task) =>
    toast(
      task.status === 'done'
        ? `Completed “${task.title}”`
        : `Done. Next one is ${dueLabel(task.due_date!).toLowerCase()}`,
      { action: { label: 'Undo', run: () => undo.mutate(task.id) } },
    )

  const update = useMutation({
    ...options,
    mutationFn: ({ id, ...change }: TaskInput & { id: string }) => api.updateTask(id, change),
    onMutate: async ({ id, ...change }) => {
      await client.cancelQueries({ queryKey: ['tasks'] })
      patch(id, change)
    },
    onSuccess: (task, change) => {
      if (change.status === 'done') announce(task)
    },
  })
  const move = useMutation({
    ...options,
    mutationFn: (m: { id: string; status: TaskStatus; beforeId: string | null }) =>
      api.moveTask(m.id, m.status, m.beforeId),
    onMutate: async ({ id, status, beforeId }) => {
      await client.cancelQueries({ queryKey: ['tasks'] })
      client.setQueriesData<Task[]>({ queryKey: ['tasks'] }, (old) => {
        if (!old) return old
        const column = old
          .filter((t) => t.status === status && t.id !== id)
          .sort((a, b) => a.position - b.position)
        const at = column.findIndex((t) => t.id === beforeId)
        const next = at < 0 ? (column.at(-1)?.position ?? 0) + 2 : column[at]!.position
        const previous = at > 0 ? column[at - 1]!.position : next - 2
        const position = (next + previous) / 2
        return old.map((t) => (t.id === id ? { ...t, status, position } : t))
      })
    },
    onSuccess: (task, { status }) => {
      if (status === 'done') announce(task)
    },
  })
  const create = useMutation({ ...options, mutationFn: api.createTask })
  const restore = useMutation({
    ...options,
    mutationFn: (id: string) => api.restoreItem({ kind: 'task', id }),
  })
  const remove = useMutation({
    ...options,
    mutationFn: (task: Task) => api.deleteTask(task.id),
    onSuccess: (_, task) =>
      toast('Task moved to trash', {
        action: { label: 'Undo', run: () => restore.mutate(task.id) },
      }),
  })
  const toggle = (task: Task) =>
    update.mutate({ id: task.id, status: task.status === 'done' ? 'todo' : 'done' })
  return { refresh, create, update, move, remove, toggle }
}
