import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { PageSummary } from '@/types'

import { isWithin } from './tree'

export const usePages = () => useQuery({ queryKey: ['pages'], queryFn: api.pages })

/** Title changes for a page that is open in the editor go through its own saver. */
export const liveEditors = new Map<string, { setTitle: (title: string) => void }>()

export function usePageActions() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { toast, setExpanded } = useUi()

  const refresh = useCallback(() => {
    client.invalidateQueries({ queryKey: ['pages'] })
    client.invalidateQueries({ queryKey: ['trash'] })
  }, [client])
  const options = {
    onSuccess: refresh,
    onError: (error: Error) => {
      refresh()
      toast(error.message, { tone: 'error' })
    },
  }

  const create = useMutation({
    ...options,
    mutationFn: (parentId: string | null) => api.createPage({ parent_id: parentId }),
    onSuccess: (page) => {
      refresh()
      if (page.parent_id) setExpanded(page.parent_id, true)
      navigate(`/pages/${page.id}`, { state: { isNew: true } })
    },
  })
  const restore = useMutation({ ...options, mutationFn: api.restorePage })
  const trash = useMutation({
    ...options,
    mutationFn: api.trashPage,
    onSuccess: (_, id) => {
      const openId = pathname.match(/^\/pages\/(\w+)/)?.[1]
      const pages = client.getQueryData<PageSummary[]>(['pages']) ?? []
      if (openId && isWithin(pages, openId, id)) navigate('/')
      refresh()
      toast('Moved to trash', { action: { label: 'Undo', run: () => restore.mutate(id) } })
    },
  })
  const duplicate = useMutation({
    ...options,
    mutationFn: api.duplicatePage,
    onSuccess: (page) => {
      refresh()
      navigate(`/pages/${page.id}`)
    },
  })
  const favorite = useMutation({
    ...options,
    mutationFn: (page: PageSummary) => api.updatePage(page.id, { is_favorite: !page.is_favorite }),
  })
  const move = useMutation({
    ...options,
    mutationFn: (m: { id: string; parentId: string | null; index: number }) =>
      api.movePage(m.id, m.parentId, m.index),
    onSuccess: (_, m) => {
      refresh()
      if (m.parentId) setExpanded(m.parentId, true)
    },
  })
  const rename = useMutation({
    ...options,
    mutationFn: async ({ id, title }: { id: string; title: string }) => {
      const live = liveEditors.get(id)
      if (live) return live.setTitle(title)
      const page = await api.page(id)
      await api.savePage(id, { base_version: page.version, title })
    },
  })
  return { create, trash, restore, duplicate, favorite, move, rename, refresh }
}
