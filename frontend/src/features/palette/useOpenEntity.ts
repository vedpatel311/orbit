import { useNavigate } from 'react-router'

import { useOpenTask } from '@/features/tasks/useTasks'
import { api } from '@/services/api'
import { toIso } from '@/utils/dates'

/** Goes to anything search or the assistant can point at. */
export function useOpenEntity() {
  const navigate = useNavigate()
  const { open: openTask } = useOpenTask()
  return async (kind: string, id: string) => {
    if (kind === 'page') return navigate(`/pages/${id}`)
    if (kind === 'file') return navigate(`/files?file=${id}`)
    if (kind === 'canvas') return navigate(`/canvas/${id}`)
    if (kind === 'project') return navigate(`/projects/${id}`)
    if (kind === 'task') return openTask(id)
    if (kind === 'record') {
      const record = await api.record(id).catch(() => null)
      return navigate(record ? `/databases/${record.database_id}?record=${id}` : '/databases')
    }
    if (kind === 'web') return void window.open(id, '_blank', 'noopener,noreferrer')
    if (kind === 'agenda') return navigate('/tasks')
    const event = await api.event(id).catch(() => null)
    const date = event && (event.start_date ?? toIso(new Date(event.starts_at!)))
    navigate(date ? `/calendar?view=week&date=${date}` : '/calendar')
  }
}
