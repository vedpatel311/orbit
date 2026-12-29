import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { InboxChoice, InboxItem } from '@/types'

export const useInboxCount = () =>
  useQuery({ queryKey: ['inbox', 'count'], queryFn: api.inboxCount })

export const useInbox = (done: boolean) =>
  useQuery({
    queryKey: ['inbox', done ? 'done' : 'open'],
    queryFn: () => api.inbox(done),
    // Follows the reading while it goes on in the background.
    refetchInterval: ({ state }) =>
      state.data?.some((item) => item.status === 'waiting') ? 1500 : false,
  })

export function useInboxActions() {
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const common = {
    // Filing touches pages, tasks and projects alike.
    onSettled: () => client.invalidateQueries(),
    onError: (e: Error) => toast(e.message, { tone: 'error' }),
  }
  const change = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'open-link' | 'undo' | 'archive' }) =>
      api.changeInboxItem(id, action),
    ...common,
  })
  const undo = (id: string) => ({
    label: 'Undo',
    run: () => change.mutate({ id, action: 'undo' }),
  })
  const file = useMutation({
    mutationFn: ({ item, choice }: { item: InboxItem; choice: InboxChoice }) =>
      api.fileInboxItem(item.id, choice),
    ...common,
    onSuccess: (item) =>
      toast(`Filed “${item.filed_as[0]?.title ?? item.title}”`, { action: undo(item.id) }),
  })
  const remove = useMutation({ mutationFn: api.deleteInboxItem, ...common })
  return {
    change,
    file,
    remove,
    archive: (id: string) =>
      change.mutate(
        { id, action: 'archive' },
        { onSuccess: () => toast('Archived', { action: undo(id) }) },
      ),
  }
}
