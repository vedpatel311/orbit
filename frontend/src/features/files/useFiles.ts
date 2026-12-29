import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { FilePatch } from '@/types'

export const useFiles = () =>
  useQuery({
    queryKey: ['files'],
    queryFn: () => api.files(),
    // Follows the reading of new files.
    refetchInterval: ({ state }) =>
      state.data?.some((f) => f.text_state === 'waiting') ? 2000 : false,
  })

export function useFileActions() {
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const refresh = () => {
    for (const k of ['files', 'file', 'trash-items'])
      void client.invalidateQueries({ queryKey: [k] })
  }
  const onError = (e: Error) => toast(e.message, { tone: 'error' })
  const update = useMutation({
    mutationFn: ({ id, ...body }: FilePatch & { id: string }) => api.updateFile(id, body),
    onSuccess: (saved) => client.setQueryData(['file', saved.id], saved),
    onSettled: refresh,
    onError,
  })
  const upload = useMutation({
    mutationFn: async ({ files, folder }: { files: File[]; folder: string }) => {
      const known = new Set((await api.files()).map((f) => f.id))
      const problems: string[] = []
      let [added, already] = [0, 0]
      for (const file of files) {
        try {
          const stored = await api.upload(file)
          if (known.has(stored.id)) already++
          else {
            added++
            known.add(stored.id)
            if (folder) await api.updateFile(stored.id, { folder })
          }
        } catch (e) {
          problems.push(`${file.name}: ${(e as Error).message}`)
        }
      }
      return { added, already, problems }
    },
    onSuccess: ({ added, already, problems }) => {
      if (problems.length) return toast(problems.slice(0, 3).join('\n'), { tone: 'error' })
      const parts = [
        added && `${added} file${added === 1 ? '' : 's'} added`,
        already && `${already} already here`,
      ]
      toast(parts.filter(Boolean).join(', '))
    },
    onError,
    onSettled: refresh,
  })
  const remove = useMutation({
    mutationFn: api.deleteFile,
    onSuccess: (_, id) =>
      toast('Moved to the trash', {
        action: {
          label: 'Undo',
          run: () => void api.restoreItem({ kind: 'file', id }).then(refresh),
        },
      }),
    onError,
    onSettled: refresh,
  })
  return { update, upload, remove, refresh }
}
