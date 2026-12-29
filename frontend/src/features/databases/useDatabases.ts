import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'

import { api, ApiError } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Database, DatabaseDesign, DatabaseRecord, RecordChange } from '@/types'

export const useDatabases = () => useQuery({ queryKey: ['databases'], queryFn: api.databases })

export const useDatabase = (id: string) =>
  useQuery({
    queryKey: ['database', id],
    queryFn: () => api.database(id),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  })

export type DesignChange = Partial<DatabaseDesign> & { lose_values?: boolean }

export function useDatabaseActions(id: string) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const toast = useUi((s) => s.toast)
  const key = ['database', id]
  const patch = (change: (old: Database) => Database) =>
    client.setQueryData<Database>(key, (old) => old && change(old))
  const isLast = () => client.isMutating({ mutationKey: key }) <= 1
  const refresh = () => {
    for (const k of [...(isLast() ? [key] : []), ['databases'], ['trash-items']])
      void client.invalidateQueries({ queryKey: k })
  }
  const onError = (e: Error) => {
    toast(e.message, { tone: 'error' })
    refresh()
  }

  // Changes go one after the other. An answer is only taken over when nothing newer waits.
  const inOrder = { mutationKey: key, scope: { id: `database-${id}` } }

  const design = useMutation({
    ...inOrder,
    mutationFn: (change: DesignChange) => api.updateDatabase(id, change),
    onMutate: async (change) => {
      await client.cancelQueries({ queryKey: key })
      // Values may turn into something else with a column's type, so columns wait.
      if (!change.properties) patch((old) => ({ ...old, ...change }))
    },
    onSuccess: (saved) => {
      if (isLast()) client.setQueryData(key, saved)
      void client.invalidateQueries({ queryKey: ['databases'] })
    },
    onError: (e) => {
      // The column form asks what to do about values that would be lost.
      if (e instanceof ApiError && e.status === 409) refresh()
      else onError(e)
    },
  })
  const remove = useMutation({
    mutationFn: () => api.deleteDatabase(id),
    onSuccess: () => {
      void navigate('/databases')
      refresh()
      toast('Moved to the trash', {
        action: {
          label: 'Undo',
          run: () => void api.restoreItem({ kind: 'database', id }).then(refresh),
        },
      })
    },
    onError,
  })
  const add = useMutation({
    ...inOrder,
    mutationFn: ({ title = '', values = {} }: Partial<Pick<DatabaseRecord, 'title' | 'values'>>) =>
      api.createRecord(id, { title, values }),
    onSuccess: (record) => {
      // A refresh that was under way may have brought it already.
      patch((old) =>
        old.records.some((r) => r.id === record.id)
          ? old
          : { ...old, records: [...old.records, record] },
      )
      refresh()
    },
    onError,
  })
  const change = useMutation({
    ...inOrder,
    mutationFn: ({ record, ...body }: RecordChange & { record: string }) =>
      api.updateRecord(record, body),
    onMutate: async ({ record, title, values, before_id }) => {
      await client.cancelQueries({ queryKey: key })
      patch((old) => {
        const now = old.records.find((r) => r.id === record)
        if (!now) return old
        const next = { ...now, title: title ?? now.title, values: { ...now.values } }
        for (const [k, v] of Object.entries(values ?? {})) {
          if (v === null) delete next.values[k]
          else next.values[k] = v
        }
        if (before_id === undefined)
          return { ...old, records: old.records.map((r) => (r === now ? next : r)) }
        const others = old.records.filter((r) => r !== now)
        const at = others.findIndex((r) => r.id === before_id)
        others.splice(at < 0 ? others.length : at, 0, next)
        return { ...old, records: others }
      })
    },
    // Titles of newly linked pages come with the whole database.
    onSettled: () => (isLast() ? client.invalidateQueries({ queryKey: key }) : undefined),
    onError,
  })
  const drop = useMutation({
    mutationFn: api.deleteRecord,
    onSuccess: (_, record) => {
      patch((old) => ({ ...old, records: old.records.filter((r) => r.id !== record) }))
      refresh()
      toast('Moved to the trash', {
        action: {
          label: 'Undo',
          run: () => void api.restoreItem({ kind: 'record', id: record }).then(refresh),
        },
      })
    },
    onError,
  })
  return { design, remove, add, change, drop }
}
