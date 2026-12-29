import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { PageIcon } from '@/components/PageIcon'
import { Button, Dialog, Empty, Problem } from '@/components/ui'
import { api } from '@/services/api'
import type { Page, PageSummary } from '@/types'
import { cx, pageTitle, timeAgo } from '@/utils'

import { isWithin, pathTo } from './tree'
import { usePageActions, usePages } from './usePages'

const field =
  'h-9 w-full rounded-md border border-line bg-bg px-3 text-[13px] outline-none focus:border-accent placeholder:text-faint'

export function RenameDialog({ page, onClose }: { page: PageSummary; onClose: () => void }) {
  const [title, setTitle] = useState(page.title)
  const { rename } = usePageActions()
  return (
    <Dialog open onClose={onClose} title="Rename page">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          rename.mutate({ id: page.id, title: title.trim() })
          onClose()
        }}
      >
        <input
          autoFocus
          aria-label="Page title"
          maxLength={500}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onFocus={(e) => e.target.select()}
          className={field}
        />
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit">
            Rename
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

export function MoveDialog({ page, onClose }: { page: PageSummary; onClose: () => void }) {
  const { data: pages = [] } = usePages()
  const { move } = usePageActions()
  const [query, setQuery] = useState('')
  const targets = pages.filter(
    (p) =>
      p.id !== page.parent_id &&
      !isWithin(pages, p.id, page.id) &&
      pageTitle(p).toLowerCase().includes(query.toLowerCase()),
  )
  const go = (parentId: string | null) => {
    const index = pages.filter((p) => p.parent_id === parentId).length
    move.mutate({ id: page.id, parentId, index })
    onClose()
  }
  const row =
    'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-hover'
  return (
    <Dialog open onClose={onClose} title={`Move “${pageTitle(page)}”`}>
      <input
        autoFocus
        aria-label="Find a page"
        placeholder="Find a page"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className={field}
      />
      <div className="mt-2">
        {page.parent_id && !query && (
          <button type="button" className={row} onClick={() => go(null)}>
            Top level
          </button>
        )}
        {targets.slice(0, 50).map((p) => (
          <button type="button" key={p.id} className={row} onClick={() => go(p.id)}>
            <PageIcon name={p.icon} />
            <span className="truncate">{pageTitle(p)}</span>
            <span className="ml-auto truncate text-faint">
              {pathTo(pages, p.id).slice(0, -1).map(pageTitle).join(' / ')}
            </span>
          </button>
        ))}
        {!targets.length && <Empty title="No other page to move to" />}
      </div>
    </Dialog>
  )
}

const REASONS: Record<string, string> = {
  autosave: 'Edited',
  living: 'Before a refresh',
  before_restore: 'Before a restore',
  conflict: 'Replaced after a conflict',
}

export function HistoryDialog({
  pageId,
  onClose,
  onRestored,
}: {
  pageId: string
  onClose: () => void
  onRestored: (page: Page) => void
}) {
  const list = useQuery({
    queryKey: ['revisions', pageId],
    queryFn: () => api.revisions(pageId),
    gcTime: 0,
  })
  const [picked, setPicked] = useState<string | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const id = picked ?? list.data?.[0]?.id
  const revision = useQuery({
    queryKey: ['revision', id],
    queryFn: () => api.revision(pageId, id!),
    enabled: !!id,
  })
  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title="Version history"
      description="Restoring a version keeps the current text here too, so you can always go back."
    >
      {list.error && <Problem error={list.error} retry={() => list.refetch()} />}
      {list.data?.length === 0 && (
        <Empty title="No earlier versions yet">
          Orbit keeps one every few minutes while you edit.
        </Empty>
      )}
      {!!list.data?.length && (
        <div className="flex gap-5">
          <ul className="w-52 shrink-0">
            {list.data.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  aria-pressed={r.id === id}
                  onClick={() => setPicked(r.id)}
                  className={cx(
                    'w-full rounded-md px-2.5 py-1.5 text-left text-[13px] hover:bg-hover',
                    r.id === id && 'bg-active',
                  )}
                >
                  {new Date(r.created_at).toLocaleString(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                  <span className="block text-xs text-faint">
                    {REASONS[r.reason] ?? r.reason}, {timeAgo(r.created_at)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="min-w-0 flex-1">
            {revision.data && (
              <>
                <div className="mb-3 flex items-center gap-3">
                  <h3 className="flex-1 truncate text-lg font-semibold">
                    {pageTitle(revision.data)}
                  </h3>
                  <Button
                    variant="primary"
                    onClick={() =>
                      api.restoreRevision(pageId, revision.data.id).then(onRestored).catch(setError)
                    }
                  >
                    Restore
                  </Button>
                </div>
                {error && <p className="mb-2 text-danger">{error.message}</p>}
                <BlockPreview blocks={revision.data.content} />
              </>
            )}
          </div>
        </div>
      )}
    </Dialog>
  )
}

function inlineText(content: unknown): string {
  if (!Array.isArray(content)) return ''
  return content
    .map((i) => i.text ?? i.props?.title ?? (i.content ? inlineText(i.content) : ''))
    .join('')
}

/** A light read-only outline. Mounting a second full editor just to compare text isn't worth it. */
function BlockPreview({ blocks }: { blocks: unknown[] }) {
  return blocks.map((raw, i) => {
    const block = raw as {
      type: string
      props?: Record<string, unknown>
      content?: unknown
      children?: unknown[]
    }
    const rows = (block.content as { rows?: { cells: unknown[] }[] } | undefined)?.rows
    const cell = (c: unknown) => inlineText((c as { content?: unknown }).content ?? c)
    const text = rows
      ? rows.map((r) => r.cells.map(cell).join('  |  ')).join('\n')
      : inlineText(block.content) || String(block.props?.name ?? '')
    const prefix = block.type.endsWith('ListItem')
      ? block.type === 'checkListItem'
        ? block.props?.checked
          ? '☑ '
          : '☐ '
        : '• '
      : ''
    return (
      <div key={i} className="text-[13.5px]">
        <p
          className={cx(
            'min-h-3 py-0.5 break-words whitespace-pre-wrap',
            block.type === 'heading' && 'pt-2 text-[15px] font-semibold',
            block.type === 'codeBlock' && 'rounded bg-hover px-2 font-mono text-xs',
          )}
        >
          {prefix}
          {text}
        </p>
        {!!block.children?.length && (
          <div className="pl-5">
            <BlockPreview blocks={block.children} />
          </div>
        )}
      </div>
    )
  })
}
