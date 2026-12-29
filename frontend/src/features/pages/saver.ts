import { ApiError, type SaveBody } from '@/services/api'
import type { BlockJson, Page } from '@/types'

export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'offline' | 'conflict' | 'error'
type Edit = { title?: string; content?: BlockJson[] }
type Draft = Edit & { base: number; inFlight: boolean }
type Send = (id: string, body: SaveBody, keepalive?: boolean) => Promise<Page>
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const DEBOUNCE = 700
const RETRY = [1000, 2000, 5000, 10000]
/** Browsers cap the total body size of requests that outlive the page. */
const KEEPALIVE_LIMIT = 60_000
const draftKey = (id: string) => `orbit-draft:${id}`

/**
 * Saves one page's edits in order. At most one request runs at a time, every request
 * names the version it was based on, and unsaved work is kept as a local draft if the
 * window closes or the server is unreachable.
 */
export class PageSaver {
  status: SaveStatus = 'saved'
  private pending: Edit | null = null
  private sending: Edit | null = null
  private running: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private failures = 0
  private closed = false

  constructor(
    readonly id: string,
    private version: number,
    private send: Send,
    private onStatus: (status: SaveStatus) => void,
    private onSaved: (page: Page) => void,
    private store: Store = localStorage,
  ) {}

  edit(change: Edit) {
    this.pending = { ...this.pending, ...change }
    if (this.status === 'conflict') return // Waits for the person to choose.
    if (!this.running) this.set('unsaved')
    this.schedule(DEBOUNCE)
  }

  /** Save now. Resolves once nothing is pending, or saving can't continue. */
  async flush(): Promise<void> {
    clearTimeout(this.timer)
    while (this.running || (this.pending && this.status !== 'conflict')) {
      await (this.running ?? this.run())
      if (this.status === 'offline' || this.status === 'error') return
    }
  }

  /** Whether the server has something newer and nothing here would be lost by loading it. */
  canTakeOver(version: number) {
    return version > this.version && this.status === 'saved' && !this.unsaved()
  }

  /** After a conflict: save this window's text over the other version, which is kept in history. */
  async overwrite(currentVersion: number) {
    this.version = currentVersion
    this.set('unsaved')
    await this.run(true)
  }

  /** Called as the window goes away, when nothing can be awaited. */
  persistOnExit() {
    const edit = this.unsaved()
    if (!edit) return
    this.writeDraft(edit)
    if (this.running || this.status === 'conflict') return
    const body = { base_version: this.version, ...edit }
    if (new Blob([JSON.stringify(body)]).size < KEEPALIVE_LIMIT) {
      this.send(this.id, body, true).catch(() => {}) // The draft covers a failure.
    }
  }

  discard() {
    clearTimeout(this.timer)
    this.pending = null
    this.store.removeItem(draftKey(this.id))
  }

  /** Stop retrying in the background; whatever is unsaved stays as a draft. */
  close() {
    this.closed = true
    clearTimeout(this.timer)
    const edit = this.unsaved()
    if (edit) this.writeDraft(edit)
  }

  private unsaved(): Edit | null {
    return this.pending || this.sending ? { ...this.sending, ...this.pending } : null
  }

  private writeDraft(edit: Edit) {
    const draft: Draft = { ...edit, base: this.version, inFlight: this.sending !== null }
    try {
      this.store.setItem(draftKey(this.id), JSON.stringify(draft))
    } catch {
      // Storage is full. The page stays open and keeps retrying the save.
    }
  }

  private schedule(delay: number) {
    clearTimeout(this.timer)
    if (this.closed) return
    this.timer = setTimeout(() => void (this.running ?? this.run()), delay)
  }

  private run(keepReplaced = false): Promise<void> {
    clearTimeout(this.timer)
    this.running = this.attempt(keepReplaced).finally(() => {
      this.running = null
      if (this.pending && this.status === 'saved') {
        this.set('unsaved')
        this.schedule(DEBOUNCE)
      }
    })
    return this.running
  }

  private async attempt(keepReplaced: boolean) {
    if (!this.pending) return
    const edit = this.pending
    this.sending = edit
    this.pending = null
    this.set('saving')
    try {
      const page = await this.send(this.id, {
        base_version: this.version,
        ...edit,
        ...(keepReplaced ? { keep_replaced: true } : {}),
      })
      this.version = page.version
      this.failures = 0
      this.store.removeItem(draftKey(this.id))
      this.sending = null
      this.set('saved')
      this.onSaved(page)
    } catch (error) {
      this.pending = { ...edit, ...(this.pending as Edit | null) }
      this.sending = null
      this.writeDraft(this.pending)
      const status = error instanceof ApiError ? error.status : 0
      if (status === 409) {
        this.set('conflict')
      } else if (status === 0 || status >= 500) {
        this.set('offline')
        this.schedule(RETRY[Math.min(this.failures++, RETRY.length - 1)]!)
      } else {
        this.set('error') // Refused as invalid: retrying the same text can't help.
      }
    }
  }

  private set(status: SaveStatus) {
    if (this.status === status) return
    this.status = status
    this.onStatus(status)
  }
}

export type Recovery =
  | { kind: 'none' }
  /** The draft continues from what the server has. */
  | { kind: 'apply'; edit: Edit }
  /** The page changed since the draft was written, so both must be kept. */
  | { kind: 'diverged'; edit: Edit }

export function recoverDraft(page: Page, store: Store = localStorage): Recovery {
  const raw = store.getItem(draftKey(page.id))
  if (!raw) return { kind: 'none' }
  let draft: Draft
  try {
    draft = JSON.parse(raw)
  } catch {
    store.removeItem(draftKey(page.id))
    return { kind: 'none' }
  }
  const { base, inFlight, ...edit } = draft
  const same =
    (edit.title === undefined || edit.title === page.title) &&
    (edit.content === undefined || JSON.stringify(edit.content) === JSON.stringify(page.content))
  if (same) {
    store.removeItem(draftKey(page.id))
    return { kind: 'none' }
  }
  const continues = page.version === base || (inFlight && page.version === base + 1)
  return { kind: continues ? 'apply' : 'diverged', edit }
}

export const clearDraft = (id: string, store: Store = localStorage) =>
  store.removeItem(draftKey(id))

/** Saves still finishing after their page was closed, so reopening it can wait for them. */
export const closingSaves = new Map<string, Promise<void>>()
