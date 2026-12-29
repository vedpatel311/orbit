import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'

import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Preferences, Theme } from '@/types'

export const usePreferences = () => useQuery({ queryKey: ['settings'], queryFn: api.settings })

export function useUpdatePreferences() {
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  return useMutation({
    mutationFn: api.updateSettings,
    onMutate: (change: Partial<Preferences>) => {
      const before = client.getQueryData<Preferences>(['settings'])
      client.setQueryData<Preferences>(['settings'], (old) => old && { ...old, ...change })
      return before
    },
    onError: (error, _change, before) => {
      client.setQueryData(['settings'], before)
      toast(error.message, { tone: 'error' })
    },
  })
}

const media = () => window.matchMedia('(prefers-color-scheme: dark)')

function useSystemDark() {
  return useSyncExternalStore(
    (notify) => {
      const query = media()
      query.addEventListener('change', notify)
      return () => query.removeEventListener('change', notify)
    },
    () => media().matches,
  )
}

export function useDark() {
  const system = useSystemDark()
  const { data } = usePreferences()
  const theme = data?.theme ?? ((localStorage.getItem('orbit-theme') as Theme | null) || 'system')
  return theme === 'dark' || (theme === 'system' && system)
}

/** Applies the theme to the document and remembers it for the next first paint. */
export function useApplyTheme() {
  const dark = useDark()
  const { data } = usePreferences()
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    if (data) localStorage.setItem('orbit-theme', data.theme)
  }, [dark, data])
}
