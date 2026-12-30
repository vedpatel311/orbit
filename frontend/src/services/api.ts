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

async function send(path: string, options: Options = {}): Promise<Response> {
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
  return response
}

export async function request<T>(path: string, options: Options = {}): Promise<T> {
  const response = await send(path, options)
  const text = await response.text()
  return (text ? JSON.parse(text) : undefined) as T
}

/** Reads server-sent events as they arrive. */
export async function* events<T>(path: string, options: Options): AsyncGenerator<T> {
  const response = await send(path, options)
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    buffer += value
    const parts = buffer.split('\n\n')
    buffer = parts.pop()!
    for (const part of parts) yield JSON.parse(part.replace(/^data: /, '')) as T
  }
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
  backupSchedule: () => request<{ problem: string | null }>('/backups/schedule'),
  learning: () => request<T.Learning>('/learning'),
  forgetLearning: () => request<void>('/learning', { method: 'DELETE' }),
  agents: () => request<T.Agent[]>('/agents'),
  agentTools: () => request<T.AgentTool[]>('/agents/tools'),
  createAgent: (body: T.AgentInput) => request<T.Agent>('/agents', { method: 'POST', body }),
  updateAgent: (id: string, body: Partial<T.AgentInput>) =>
    request<T.Agent>(`/agents/${id}`, { method: 'PATCH', body }),
  deleteAgent: (id: string) => request<void>(`/agents/${id}`, { method: 'DELETE' }),
  startRun: (id: string, body: { task: string; page_id: string | null }) =>
    request<T.AgentRun>(`/agents/${id}/runs`, { method: 'POST', body }),
  agentRuns: () => request<T.AgentRun[]>('/agent-runs'),
  agentRun: (id: string) => request<T.AgentRun>(`/agent-runs/${id}`),
  cancelRun: (id: string) => request<T.AgentRun>(`/agent-runs/${id}/cancel`, { method: 'POST' }),
  decideIdea: (id: string, n: number, accept: boolean) =>
    request<T.AgentRun>(`/agent-runs/${id}/ideas/${n}`, { method: 'POST', body: { accept } }),
  automations: () => request<T.Automation[]>('/automations'),
  createAutomation: (body: T.AutomationInput) =>
    request<T.Automation>('/automations', { method: 'POST', body }),
  updateAutomation: (id: string, body: Partial<T.AutomationInput>) =>
    request<T.Automation>(`/automations/${id}`, { method: 'PATCH', body }),
  deleteAutomation: (id: string) => request<void>(`/automations/${id}`, { method: 'DELETE' }),
  runAutomation: (id: string) =>
    request<T.AutomationRun>(`/automations/${id}/run`, { method: 'POST' }),
  draftAutomation: (text: string) =>
    request<{ automation: T.AutomationInput; unsure: string[] }>('/automations/draft', {
      method: 'POST',
      body: { text },
    }),
  automationRuns: () => request<T.AutomationRun[]>('/automation-runs'),
  cancelAutomationRun: (id: string) =>
    request<T.AutomationRun>(`/automation-runs/${id}/cancel`, { method: 'POST' }),
  canvases: () => request<T.CanvasSummary[]>('/canvases'),
  canvas: (id: string) => request<T.Canvas>(`/canvases/${id}`),
  createCanvas: (name: string) =>
    request<T.Canvas>('/canvases', { method: 'POST', body: { name } }),
  updateCanvas: (id: string, body: T.CanvasPatch) =>
    request<T.Canvas>(`/canvases/${id}`, { method: 'PATCH', body }),
  deleteCanvas: (id: string) => request<void>(`/canvases/${id}`, { method: 'DELETE' }),
  canvasToPage: (id: string, cards: string[] | null, ordered: boolean) =>
    request<{ page_id: string }>(`/canvases/${id}/${ordered ? 'help/' : ''}page`, {
      method: 'POST',
      body: { cards },
    }),
  suggestGroups: (id: string, cards: string[] | null) =>
    request<T.CardGroup[]>(`/canvases/${id}/help/groups`, { method: 'POST', body: { cards } }),
  suggestConnections: (id: string, cards: string[] | null) =>
    request<Omit<T.CanvasLink, 'id'>[]>(`/canvases/${id}/help/connections`, {
      method: 'POST',
      body: { cards },
    }),
  findConcepts: (id: string, cards: string[] | null) =>
    request<{ text: string; parent: string | null }[]>(`/canvases/${id}/help/concepts`, {
      method: 'POST',
      body: { cards },
    }),
  mindMap: (page_id: string) =>
    request<T.MindMap>('/canvases/help/mind-map', { method: 'POST', body: { page_id } }),
  databases: () => request<T.DatabaseSummary[]>('/databases'),
  database: (id: string) => request<T.Database>(`/databases/${id}`),
  createDatabase: (body: T.DatabaseDesign) =>
    request<T.Database>('/databases', { method: 'POST', body }),
  draftDatabase: (text: string) =>
    request<T.DatabaseDesign>('/databases/draft', { method: 'POST', body: { text } }),
  importDatabase: (file: File) => {
    const body = new FormData()
    body.append('file', file)
    return request<T.Database>('/databases/import', { method: 'POST', body })
  },
  updateDatabase: (id: string, body: Partial<T.DatabaseDesign> & { lose_values?: boolean }) =>
    request<T.Database>(`/databases/${id}`, { method: 'PATCH', body }),
  deleteDatabase: (id: string) => request<void>(`/databases/${id}`, { method: 'DELETE' }),
  record: (id: string) => request<T.DatabaseRecord>(`/records/${id}`),
  createRecord: (id: string, body: Pick<T.DatabaseRecord, 'title' | 'values'>) =>
    request<T.DatabaseRecord>(`/databases/${id}/records`, { method: 'POST', body }),
  updateRecord: (id: string, body: T.RecordChange) =>
    request<T.DatabaseRecord>(`/records/${id}`, { method: 'PATCH', body }),
  deleteRecord: (id: string) => request<void>(`/records/${id}`, { method: 'DELETE' }),
  living: (id: string) => request<T.Living | null>(`/pages/${id}/living`),
  setLiving: (id: string, body: T.LivingInput) =>
    request<T.Living>(`/pages/${id}/living`, { method: 'PUT', body }),
  stopLiving: (id: string) => request<void>(`/pages/${id}/living`, { method: 'DELETE' }),
  refreshLiving: (id: string) =>
    request<T.Living>(`/pages/${id}/living/refresh`, { method: 'POST' }),
  undoLiving: (id: string) => request<T.Living>(`/pages/${id}/living/undo`, { method: 'POST' }),
  graph: () => request<T.Graph>('/graph'),
  connections: (id: string) => request<T.Connections>(`/pages/${id}/connections`),
  setPageTags: (id: string, tags: string[]) =>
    request<string[]>(`/pages/${id}/tags`, { method: 'PUT', body: { tags } }),
  tagIdeas: (id: string) => request<string[]>(`/pages/${id}/tag-ideas`, { method: 'POST' }),
  connect: (id: string, other: string, on: boolean) =>
    request<void>(`/pages/${id}/connections/${other}`, { method: on ? 'PUT' : 'DELETE' }),
  dismissSuggestion: (id: string, kind: 'page' | 'tag', value: string, dismissed: boolean) =>
    request<void>(`/pages/${id}/dismissals`, {
      method: 'POST',
      body: { kind, value, dismissed },
    }),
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
  files: (linked?: { kind: 'page' | 'project'; id: string }) =>
    request<T.StoredFile[]>(
      linked ? `/files?linked_kind=${linked.kind}&linked_id=${linked.id}` : '/files',
    ),
  file: (id: string) => request<T.FileDetail>(`/files/${id}`),
  updateFile: (id: string, body: T.FilePatch) =>
    request<T.FileDetail>(`/files/${id}`, { method: 'PATCH', body }),
  deleteFile: (id: string) => request<void>(`/files/${id}`, { method: 'DELETE' }),
  searchFiles: (q: string, signal?: AbortSignal) =>
    request<T.SearchHit[]>(`/search?kind=file&limit=100&q=${encodeURIComponent(q)}`, { signal }),
  inbox: (done = false) => request<T.InboxItem[]>(`/inbox?done=${done}`),
  inboxCount: () => request<number>('/inbox/count'),
  addToInbox: (text: string) => request<T.InboxItem>('/inbox', { method: 'POST', body: { text } }),
  addFileToInbox: (file: File) => {
    const body = new FormData()
    body.append('file', file)
    return request<T.InboxItem>('/inbox/files', { method: 'POST', body })
  },
  fileInboxItem: (id: string, body: T.InboxChoice) =>
    request<T.InboxItem>(`/inbox/${id}/file`, { method: 'POST', body }),
  changeInboxItem: (id: string, action: 'open-link' | 'undo' | 'archive') =>
    request<T.InboxItem>(`/inbox/${id}/${action}`, { method: 'POST' }),
  deleteInboxItem: (id: string) => request<void>(`/inbox/${id}`, { method: 'DELETE' }),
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
      `/tasks?${query({ limit: params.scope === 'done' ? 1000 : 5000, ...params })}`,
    ),
  task: (id: string) => request<T.Task>(`/tasks/${id}`),
  createTask: (body: T.TaskInput & { title: string }) =>
    request<T.Task>('/tasks', { method: 'POST', body }),
  createTasks: (tasks: (T.TaskInput & { title: string })[]) =>
    request<T.Task[]>('/tasks/batch', { method: 'POST', body: { tasks } }),
  nextTasks: () => request<{ task: T.Task; reasons: string[] }[]>('/tasks/next'),
  tasksInPage: (id: string) => request<T.TaskIdea[]>(`/tasks/ideas/page/${id}`, { method: 'POST' }),
  stepsOfTask: (id: string) =>
    request<T.StepIdea[]>(`/tasks/${id}/ideas/steps`, { method: 'POST' }),
  freeTimes: (id: string) =>
    request<{ starts_at: string; ends_at: string }[]>(`/tasks/${id}/free-times`),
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

  aiStatus: () => request<T.AiStatus>('/ai/status'),
  updateAi: (body: Partial<T.AiSettings>) =>
    request<T.AiSettings>('/ai/settings', { method: 'PATCH', body }),
  downloadSearchModel: () => request<void>('/ai/search-model', { method: 'POST' }),
  pullModel: (name: string) =>
    events<{
      status?: string
      total?: number
      completed?: number
      type?: string
      message?: string
    }>('/ai/models', { method: 'POST', body: { name } }),
  write: (
    body: { action: T.WritingAction; text: string; instruction?: string },
    signal: AbortSignal,
  ) => events<T.AskEvent>('/ai/write', { method: 'POST', body, signal }),
  conversations: () => request<T.Conversation[]>('/ai/conversations'),
  conversation: (id: string) => request<T.ChatMessage[]>(`/ai/conversations/${id}`),
  deleteConversation: (id: string) =>
    request<void>(`/ai/conversations/${id}`, { method: 'DELETE' }),
  ask: (question: string, conversation_id: string | null, signal: AbortSignal) =>
    events<T.AskEvent>('/ai/ask', { method: 'POST', body: { question, conversation_id }, signal }),
}

export const fileUrl = (id: string) => `/api/v1/files/${id}/content`
