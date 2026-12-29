import type * as T from '@/types'
import type { BlockJson, Page, PageSummary, Preferences } from '@/types'

export class ApiError extends Error {
  constructor(
    /** HTTP status, or 0 when Orbit's local server can't be reached. */
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
  }
}

type Options = { method?: string; body?: unknown; keepalive?: boolean; signal?: AbortSignal }

export async function request<T>(path: string, options: Options = {}): Promise<T> {
  const { body, method = 'GET', ...rest } = options
  const isForm = body instanceof FormData
  let response: Response
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers: {
        'X-Orbit-Client': 'web',
        ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
      },
      body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
      ...rest,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError(0, "Orbit's local server isn't responding. Start it with ./scripts/start.sh")
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new ApiError(
      response.status,
      payload?.error?.message ?? 'Something went wrong.',
      payload?.error?.details,
    )
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T)
}

function query(params: Record<string, string | number | undefined>) {
  const pairs = Object.entries(params).filter(([, v]) => v !== undefined)
  return new URLSearchParams(pairs.map(([k, v]) => [k, String(v)])).toString()
}

export type SaveBody = {
  base_version: number
  title?: string
  content?: BlockJson[]
  keep_replaced?: boolean
}

export const api = {
  pages: () => request<PageSummary[]>('/pages'),
  page: (id: string) => request<Page>(`/pages/${id}`),
  createPage: (body: { title?: string; parent_id?: string | null; content?: BlockJson[] }) =>
    request<Page>('/pages', { method: 'POST', body }),
  savePage: (id: string, body: SaveBody, keepalive = false) =>
    request<Page>(`/pages/${id}`, { method: 'PUT', body, keepalive }),
  updatePage: (id: string, body: Partial<Pick<Page, 'icon' | 'cover_file_id' | 'is_favorite'>>) =>
    request<Page>(`/pages/${id}`, { method: 'PATCH', body }),
  movePage: (id: string, parent_id: string | null, index: number) =>
    request<Page>(`/pages/${id}/move`, { method: 'POST', body: { parent_id, index } }),
  duplicatePage: (id: string) => request<Page>(`/pages/${id}/duplicate`, { method: 'POST' }),
  opened: (id: string) => request<void>(`/pages/${id}/opened`, { method: 'POST' }),
  trashPage: (id: string) => request<void>(`/pages/${id}`, { method: 'DELETE' }),
  trash: () => request<PageSummary[]>('/pages/trash'),
  restorePage: (id: string) => request<Page>(`/pages/trash/${id}/restore`, { method: 'POST' }),
  deleteForever: (id: string) => request<void>(`/pages/trash/${id}`, { method: 'DELETE' }),
  backlinks: (id: string) =>
    request<Pick<PageSummary, 'id' | 'title' | 'icon'>[]>(`/pages/${id}/backlinks`),
  revisions: (id: string) => request<T.RevisionSummary[]>(`/pages/${id}/revisions`),
  revision: (id: string, rev: string) => request<T.Revision>(`/pages/${id}/revisions/${rev}`),
  restoreRevision: (id: string, rev: string) =>
    request<Page>(`/pages/${id}/revisions/${rev}/restore`, { method: 'POST' }),
  importMarkdown: (markdown: string, title: string) =>
    request<Page>('/pages/import/markdown', { method: 'POST', body: { markdown, title } }),
  search: (q: string, signal?: AbortSignal) =>
    request<T.SearchHit[]>(`/search?q=${encodeURIComponent(q)}`, { signal }),
  upload: (file: File) => {
    const body = new FormData()
    body.append('file', file)
    return request<T.StoredFile>('/files', { method: 'POST', body })
  },
  settings: () => request<Preferences>('/settings'),
  updateSettings: (body: Partial<Preferences>) =>
    request<Preferences>('/settings', { method: 'PATCH', body }),
  backups: () => request<T.Backup[]>('/backups'),
  createBackup: () => request<T.Backup>('/backups', { method: 'POST' }),

  tasks: (params: {
    scope?: 'active' | 'done' | 'all'
    project_id?: string
    parent_id?: string
    offset?: number
  }) =>
    request<T.Task[]>(
      `/tasks?${query({ limit: params.scope === 'done' ? 100 : 5000, ...params })}`,
    ),
  task: (id: string) => request<T.Task>(`/tasks/${id}`),
  createTask: (body: T.TaskInput & { title: string }) =>
    request<T.Task>('/tasks', { method: 'POST', body }),
  updateTask: (id: string, body: T.TaskInput) =>
    request<T.Task>(`/tasks/${id}`, { method: 'PATCH', body }),
  moveTask: (id: string, status: T.TaskStatus, before_id: string | null) =>
    request<T.Task>(`/tasks/${id}/move`, { method: 'POST', body: { status, before_id } }),
  undoCompletion: (id: string) =>
    request<T.Task>(`/tasks/${id}/undo-completion`, { method: 'POST' }),
  completions: (id: string) => request<T.Completion[]>(`/tasks/${id}/completions`),
  deleteTask: (id: string) => request<void>(`/tasks/${id}`, { method: 'DELETE' }),
  parseTask: (text: string, signal?: AbortSignal) =>
    request<T.ParsedTask>('/tasks/parse', { method: 'POST', body: { text }, signal }),
  tags: () => request<{ name: string; count: number }[]>('/tags'),

  projects: () => request<T.Project[]>('/projects'),
  project: (id: string) => request<T.ProjectDetail>(`/projects/${id}`),
  createProject: (body: { name: string }) =>
    request<T.ProjectDetail>('/projects', { method: 'POST', body }),
  updateProject: (
    id: string,
    body: Partial<
      Pick<
        T.Project,
        'name' | 'summary' | 'objectives' | 'color' | 'status' | 'start_date' | 'due_date'
      >
    >,
  ) => request<T.ProjectDetail>(`/projects/${id}`, { method: 'PATCH', body }),
  deleteProject: (id: string) => request<void>(`/projects/${id}`, { method: 'DELETE' }),
  setProjectPages: (id: string, page_ids: string[]) =>
    request<T.ProjectDetail>(`/projects/${id}/pages`, { method: 'PUT', body: { page_ids } }),
  projectActivity: (id: string) => request<T.Activity[]>(`/projects/${id}/activity`),
  addMilestone: (id: string, body: { title: string; due_date?: string | null }) =>
    request<T.Milestone>(`/projects/${id}/milestones`, { method: 'POST', body }),
  updateMilestone: (
    id: string,
    milestone: string,
    body: { title?: string; due_date?: string | null; completed?: boolean },
  ) => request<T.Milestone>(`/projects/${id}/milestones/${milestone}`, { method: 'PATCH', body }),
  deleteMilestone: (id: string, milestone: string) =>
    request<void>(`/projects/${id}/milestones/${milestone}`, { method: 'DELETE' }),

  events: (window: { start: string; end: string; first: string; last: string }) =>
    request<T.Occurrence[]>(`/calendar/events?${query(window)}`),
  event: (id: string) => request<T.CalendarEvent>(`/calendar/events/${id}`),
  createEvent: (body: T.EventInput) =>
    request<T.CalendarEvent>('/calendar/events', { method: 'POST', body }),
  updateEvent: (id: string, body: T.EventInput, occurrence?: string) =>
    request<T.CalendarEvent>(`/calendar/events/${id}?${query({ occurrence })}`, {
      method: 'PATCH',
      body,
    }),
  deleteEvent: (id: string, occurrence?: string) =>
    request<void>(`/calendar/events/${id}?${query({ occurrence })}`, { method: 'DELETE' }),
  restoreEvent: (id: string, occurrence?: string) =>
    request<T.CalendarEvent>(`/calendar/events/${id}/restore?${query({ occurrence })}`, {
      method: 'POST',
    }),
  importCalendar: (file: File) => {
    const body = new FormData()
    body.append('file', file)
    return request<{ added: number; updated: number; skipped: number }>('/calendar/import', {
      method: 'POST',
      body,
    })
  },

  trashItems: () => request<T.TrashItem[]>('/trash'),
  restoreItem: (item: Pick<T.TrashItem, 'kind' | 'id'>) =>
    request<void>(`/trash/${item.kind}/${item.id}/restore`, { method: 'POST' }),
  deleteItemForever: (item: Pick<T.TrashItem, 'kind' | 'id'>) =>
    request<void>(`/trash/${item.kind}/${item.id}`, { method: 'DELETE' }),
  health: () => request<T.Health>('/health'),
}

export const fileUrl = (id: string) => `/api/v1/files/${id}/content`
