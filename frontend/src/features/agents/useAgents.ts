import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'

import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { AgentRun } from '@/types'

export const isActive = (run: AgentRun) => run.status === 'waiting' || run.status === 'running'

export const RUN_STATUS: Record<AgentRun['status'], string> = {
  waiting: 'Waiting for its turn',
  running: 'Working',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Stopped',
}

export const useAgents = () => useQuery({ queryKey: ['agents'], queryFn: api.agents })

export const useTools = () =>
  useQuery({ queryKey: ['agent-tools'], queryFn: api.agentTools, staleTime: Infinity })

export const useRuns = () =>
  useQuery({
    queryKey: ['agent-runs'],
    queryFn: api.agentRuns,
    refetchInterval: ({ state }) => (state.data?.some(isActive) ? 1500 : false),
  })

export const useRun = (id: string) =>
  useQuery({
    queryKey: ['agent-run', id],
    queryFn: () => api.agentRun(id),
    refetchInterval: ({ state }) => (state.data && isActive(state.data) ? 700 : false),
  })

/** Starts a run and shows it. */
export function useStartRun() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const toast = useUi((s) => s.toast)
  return useMutation({
    mutationFn: ({ agent, task, page }: { agent: string; task: string; page?: string }) =>
      api.startRun(agent, { task, page_id: page ?? null }),
    onSuccess: (run) => {
      void client.invalidateQueries({ queryKey: ['agent-runs'] })
      navigate(`/agents/runs/${run.id}`)
    },
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
}
