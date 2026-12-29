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
}

export type StoredFile = { id: string; name: string; mime: string; size: number }

export type Theme = 'system' | 'light' | 'dark'
export type Preferences = {
  display_name: string
  theme: Theme
  editor_width: 'normal' | 'wide'
}
export type Backup = { name: string; size: number; created_at: string }
export type Health = { status: string; version: string; pages: number; data_dir: string }
