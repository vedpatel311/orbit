import { useQuery } from '@tanstack/react-query'

import { api } from '@/services/api'

export function useAiStatus() {
  return useQuery({
    queryKey: ['ai-status'],
    queryFn: api.aiStatus,
    // Follows a download or indexing while it runs.
    refetchInterval: ({ state }) =>
      state.data?.search_model === 'downloading' || state.data?.waiting ? 2000 : 30_000,
  })
}
