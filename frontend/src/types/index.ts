export type PageSummary = {
  id: string
  parent_id: string | null
  position: number
  title: string
  icon: string | null
  is_favorite: boolean
  created_at: string
  updated_at: string
  last_opened_at: string | null
  deleted_at: string | null
}

export type BlockJson = { type: string; [key: string]: unknown }

export type Page = PageSummary & {
  content: BlockJson[]
  cover_file_id: string | null
  version: number
}

export type RevisionSummary = {
  id: string
  title: string
  page_version: number
  reason: string
  created_at: string
}
export type Revision = RevisionSummary & { content: BlockJson[] }

export type SearchHit = {
  kind: string
  entity_id: string
  title: string
  title_marked: string
  snippet: string
  match: 'keyword' | 'meaning'
}

export type StoredFile = {
  id: string
  name: string
  mime: string
  size: number
  created_at: string
  folder: string
  text_state: 'waiting' | 'read' | 'none' | 'problem'
}
export type FilePlace = { kind: 'page' | 'project' | 'canvas' | 'inbox'; id: string; title: string }
export type FileDetail = StoredFile & {
  problem: string | null
  text: string
  links: FilePlace[]
  used_in: FilePlace[]
}
export type FilePatch = {
  name?: string
  folder?: string
  links?: { kind: 'page' | 'project'; id: string }[]
}

export type Theme = 'system' | 'light' | 'dark'
export type Preferences = {
  display_name: string
  theme: Theme
  editor_width: 'normal' | 'wide'
  week_start: 'monday' | 'sunday'
  home_hidden: HomeSection[]
  backup_every: 'off' | 'daily' | 'weekly'
}
export type Backup = { name: string; size: number; created_at: string }
export type Health = { status: string; version: string; pages: number; data_dir: string }

export type TaskStatus = 'todo' | 'in_progress' | 'done'
export type Task = {
  id: string
  title: string
  description: string
  status: TaskStatus
  priority: number
  start_date: string | null
  due_date: string | null
  estimate_minutes: number | null
  recurrence: string | null
  position: number
  project_id: string | null
  milestone_id: string | null
  parent_id: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
  tags: string[]
  subtask_total: number
  subtask_done: number
  depends_on: string[]
  blocked: boolean
  page_ids: string[]
}
export type TaskInput = Partial<
  Omit<
    Task,
    | 'id'
    | 'position'
    | 'completed_at'
    | 'created_at'
    | 'updated_at'
    | 'subtask_total'
    | 'subtask_done'
    | 'blocked'
  >
>
export type ParsedTask = Pick<Task, 'title' | 'due_date' | 'priority' | 'tags' | 'recurrence'>
export type Completion = { id: string; due_date: string | null; completed_at: string }

export type ProjectStatus = 'planned' | 'active' | 'paused' | 'completed'
export type ProjectColor = 'violet' | 'blue' | 'teal' | 'green' | 'amber' | 'rose'
export type Project = {
  id: string
  name: string
  summary: string
  objectives: string
  status: ProjectStatus
  color: ProjectColor
  start_date: string | null
  due_date: string | null
  created_at: string
  updated_at: string
  task_total: number
  task_done: number
  milestone_total: number
  milestone_done: number
  progress: number | null
}
export type Milestone = {
  id: string
  title: string
  due_date: string | null
  completed_at: string | null
}
export type ProjectDetail = Project & {
  milestones: Milestone[]
  pages: Pick<PageSummary, 'id' | 'title' | 'icon'>[]
}
export type Activity = {
  id: string
  kind: string
  entity_id: string
  action: string
  title: string
  created_at: string
}

export type CalendarEvent = {
  id: string
  title: string
  description: string
  location: string
  all_day: boolean
  start_date: string | null
  end_date: string | null
  starts_at: string | null
  ends_at: string | null
  timezone: string
  recurrence: string | null
  task_id: string | null
}
export type Occurrence = CalendarEvent & { occurrence: string }
export type EventInput = Partial<Omit<CalendarEvent, 'id'>>

export type TrashItem = {
  kind: 'task' | 'project' | 'event' | 'database' | 'record' | 'canvas' | 'file'
  id: string
  title: string
  deleted_at: string
}
export type HomeSection = 'today' | 'deadlines' | 'projects' | 'recent' | 'favourites'

export type AiSettings = {
  enabled: boolean
  provider: 'ollama' | 'openai'
  base_url: string
  model: string
  context_tokens: number
  max_tokens: number
  temperature: number
  timeout_seconds: number
  semantic_search: boolean
  suggest_connections: boolean
}
export type AiStatus = {
  settings: AiSettings
  ready: boolean
  problem: string | null
  models: { name: string; size: number | null }[]
  search_model: 'not_installed' | 'missing' | 'downloading' | 'ready' | 'failed'
  passages: number
  waiting: number
}
export type Source = { number: number; kind: string; entity_id: string; title: string }
export type Conversation = { id: string; title: string; updated_at: string }
export type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  sources: Source[]
  status: 'done' | 'stopped' | 'failed'
  model: string | null
  created_at: string
}
export type AskEvent =
  | { type: 'start'; conversation_id: string; sources: Source[] }
  | { type: 'text'; text: string }
  | { type: 'error'; message: string }
  | { type: 'end'; message_id: string }
export type WritingAction =
  | 'summarise'
  | 'rewrite'
  | 'improve'
  | 'explain'
  | 'expand'
  | 'shorten'
  | 'actions'
  | 'checklist'
  | 'concepts'
  | 'custom'

export type InboxSuggestion = {
  by: 'model' | 'rules'
  kind: 'page' | 'task'
  title: string
  summary: string
  project_id: string | null
  due_date: string | null
  tags: string[]
  tasks: { title: string; due_date: string | null }[]
  related: { kind: string; id: string; title: string }[]
}
export type InboxItem = {
  id: string
  kind: 'text' | 'link' | 'file'
  original: string
  title: string
  text: string
  text_length: number
  status: 'waiting' | 'ready' | 'filed' | 'archived'
  suggestion: InboxSuggestion | null
  problem: string | null
  filed_as: { kind: string; id: string; title: string }[]
  file: { id: string; name: string; mime: string; size: number } | null
  created_at: string
}
export type InboxChoice = {
  kind: 'page' | 'task' | 'tasks'
  title: string
  summary: string
  project_id: string | null
  due_date: string | null
  tags: string[]
  tasks: { title: string; due_date: string | null }[]
}

type BriefPage = { id: string; title: string; icon: string | null }
export type RelatedPage = BriefPage & {
  score: number
  here: string
  there: string
  shared_tags: string[]
}
export type Connections = {
  tags: string[]
  suggested_tags: { name: string; score: number; because: string[] }[]
  connected: BriefPage[]
  related: RelatedPage[]
}

export type TaskIdea = {
  title: string
  quote: string
  due_date: string | null
  same_as: { id: string; title: string } | null
}
export type StepIdea = { title: string; estimate_minutes: number | null }

export type GraphNode = {
  id: string
  kind: 'page' | 'project' | 'tag'
  title: string
  icon: string | null
  color: string | null
}
export type GraphEdge = {
  source: string
  target: string
  kind: 'link' | 'connected' | 'inside' | 'project' | 'tag' | 'suggested'
  score: number | null
}
export type Graph = {
  nodes: GraphNode[]
  edges: GraphEdge[]
  topics: { name: string; page_ids: string[] }[]
  left_out: number
}

export type AgentTool = { name: string; label: string; internet: boolean }
export type AgentInput = {
  name: string
  description: string
  instructions: string
  tools: string[]
  begin_with: string[]
  model: string | null
  max_steps: number
  timeout_seconds: number
  output: 'answer' | 'page'
  suggest_tasks: boolean
}
export type Agent = AgentInput & { id: string }
export type RunIdea = {
  title: string
  quote: string
  due_date: string | null
  status: 'open' | 'added' | 'dismissed'
  task_id?: string
}
export type AgentRun = {
  id: string
  agent_id: string
  task: string
  page_id: string | null
  status: 'waiting' | 'running' | 'done' | 'failed' | 'cancelled'
  steps: { tool: string; input: string; said: string; ok: boolean }[]
  sources: Source[]
  result: string
  ideas: RunIdea[]
  result_page_id: string | null
  problem: string | null
  model: string | null
  created_at: string
  started_at: string | null
  ended_at: string | null
}

export type AutomationEvent =
  'page_edited' | 'task_created' | 'task_completed' | 'inbox_added' | 'file_added' | 'record_added'
export type Trigger =
  | { kind: 'schedule'; repeat: string | null; time: string; from?: string | null }
  | { kind: AutomationEvent }
export type Condition = { field: 'text' | 'tag' | 'project' | 'database'; value: string }
export type Action =
  | { kind: 'agent'; agent_id: string; task: string }
  | { kind: 'task'; title: string; due_in_days: number | null; project_id: string | null }
  | { kind: 'page'; title: string; text: string }
  | { kind: 'backup' }
export type AutomationInput = {
  name: string
  enabled: boolean
  trigger: Trigger
  conditions: Condition[]
  actions: Action[]
  missed: 'run' | 'skip'
}
export type Automation = AutomationInput & {
  id: string
  next_run_at: string | null
  problem: string | null
}
export type AutomationRun = {
  id: string
  automation_id: string
  reason: string
  status: 'waiting' | 'running' | 'done' | 'failed' | 'skipped' | 'cancelled'
  due_at: string
  attempts: number
  steps: (Action & {
    status: 'waiting' | 'running' | 'done' | 'failed'
    said?: string
    made?: { kind: string; id: string }
    agent_run_id?: string
  })[]
  problem: string | null
  created_at: string
  ended_at: string | null
}

export type LivingInput = {
  agent_id: string
  task: string
  repeat: string | null
  time: string
  paused: boolean
}
export type Living = LivingInput & {
  agent: string
  next_run_at: string | null
  refreshing: boolean
  refreshed_at: string | null
  problem: string | null
  can_undo: boolean
  shown_run_id: string | null
  sources: number
  page_version: number
}

export type PropertyType =
  | 'text'
  | 'number'
  | 'date'
  | 'checkbox'
  | 'select'
  | 'multi_select'
  | 'status'
  | 'url'
  | 'email'
  | 'relation'
export type PropertyOption = { id: string; name: string; color: ProjectColor }
export type Property = {
  id: string
  name: string
  type: PropertyType
  options: PropertyOption[]
  /** For a relation: "pages", or the id of a database. */
  target: string | null
}
export type FilterTest = 'contains' | 'is' | 'is_not' | 'empty' | 'not_empty' | 'more' | 'less'
export type ViewFilter = { by: string; test: FilterTest; value: string | number | boolean | null }
export type DatabaseView = {
  id: string
  name: string
  kind: 'table' | 'board' | 'list' | 'calendar'
  group_by: string | null
  date_by: string | null
  sorts: { by: string; descending: boolean }[]
  filters: ViewFilter[]
  hidden: string[]
}
export type PropertyValue = string | number | boolean | string[]
export type DatabaseDesign = {
  name: string
  title_name: string
  properties: Property[]
  views: DatabaseView[]
}
export type DatabaseRecord = {
  id: string
  database_id: string
  title: string
  values: Record<string, PropertyValue>
  created_at: string
  updated_at: string
}
export type Database = DatabaseDesign & {
  id: string
  records: DatabaseRecord[]
  linked: Record<string, string>
}
export type DatabaseSummary = { id: string; name: string; records: number; updated_at: string }
export type RecordChange = {
  title?: string
  values?: Record<string, PropertyValue | null>
  before_id?: string
}

export type CanvasCard = {
  id: string
  kind: 'text' | 'page' | 'image' | 'group'
  x: number
  y: number
  w: number
  h: number
  text: string
  color: ProjectColor | null
  page_id: string | null
  file_id: string | null
}
export type CanvasLink = { id: string; source: string; target: string; label: string }
export type PageBrief = { title: string; icon: string | null; text: string }
export type Canvas = {
  id: string
  name: string
  cards: CanvasCard[]
  links: CanvasLink[]
  version: number
  pages: Record<string, PageBrief>
}
export type CanvasSummary = { id: string; name: string; cards: number; updated_at: string }
export type CanvasPatch = Partial<Pick<Canvas, 'name' | 'cards' | 'links' | 'version'>>
export type CardGroup = { name: string; cards: string[] }
export type MindMap = { title: string; branches: { text: string; children: string[] }[] }

export type Learning = {
  accepted: number
  dismissed: number
  needed: number
  needed_of_each: number
  active: boolean
  score: number | null
  baseline: number | null
}
