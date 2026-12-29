import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { AutomationInput, AutomationRun } from '@/types'

export const isOpen = (run: AutomationRun) => run.status === 'waiting' || run.status === 'running'

export const useAutomations = () =>
  useQuery({
    queryKey: ['automations'],
    queryFn: api.automations,
    // The clock moves the next run on in the background.
    refetchInterval: 15_000,
  })

export const useAutomationRuns = () =>
  useQuery({
    queryKey: ['automation-runs'],
    queryFn: api.automationRuns,
    refetchInterval: ({ state }) => (state.data?.some(isOpen) ? 1500 : 15_000),
  })

export function useAutomationActions() {
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const common = {
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['automations'] }),
        client.invalidateQueries({ queryKey: ['automation-runs'] }),
      ]),
    onError: (e: Error) => toast(e.message, { tone: 'error' as const }),
  }
  return {
    save: useMutation({
      mutationFn: ({ id, body }: { id?: string; body: Partial<AutomationInput> }) =>
        id ? api.updateAutomation(id, body) : api.createAutomation(body as AutomationInput),
      ...common,
    }),
    remove: useMutation({ mutationFn: api.deleteAutomation, ...common }),
    run: useMutation({ mutationFn: api.runAutomation, ...common }),
    cancel: useMutation({ mutationFn: api.cancelAutomationRun, ...common }),
  }
}
