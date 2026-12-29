import type {
  Backup,
  BlockJson,
  Health,
  Page,
  PageSummary,
  Preferences,
  Revision,
  RevisionSummary,
  SearchHit,
  StoredFile,
} from '@/types'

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
  revisions: (id: string) => request<RevisionSummary[]>(`/pages/${id}/revisions`),
  revision: (id: string, rev: string) => request<Revision>(`/pages/${id}/revisions/${rev}`),
  restoreRevision: (id: string, rev: string) =>
    request<Page>(`/pages/${id}/revisions/${rev}/restore`, { method: 'POST' }),
  importMarkdown: (markdown: string, title: string) =>
    request<Page>('/pages/import/markdown', { method: 'POST', body: { markdown, title } }),
  search: (q: string, signal?: AbortSignal) =>
    request<SearchHit[]>(`/search?q=${encodeURIComponent(q)}`, { signal }),
  upload: (file: File) => {
    const body = new FormData()
    body.append('file', file)
    return request<StoredFile>('/files', { method: 'POST', body })
  },
  settings: () => request<Preferences>('/settings'),
  updateSettings: (body: Partial<Preferences>) =>
    request<Preferences>('/settings', { method: 'PATCH', body }),
  backups: () => request<Backup[]>('/backups'),
  createBackup: () => request<Backup>('/backups', { method: 'POST' }),
  health: () => request<Health>('/health'),
}

export const fileUrl = (id: string) => `/api/v1/files/${id}/content`
