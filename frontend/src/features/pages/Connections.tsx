import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link2, Plus, Sparkles, Unlink, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { PageIcon } from '@/components/PageIcon'
import { TagEditor } from '@/components/TagEditor'
import { Button, IconButton } from '@/components/ui'
import { useAiStatus } from '@/features/assistant/useAi'
import { LinkedFiles } from '@/features/files/LinkedFiles'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { RelatedPage } from '@/types'
import { cx, pageTitle } from '@/utils'

function useConnections(pageId: string) {
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const { data } = useQuery({
    queryKey: ['connections', pageId],
    queryFn: () => api.connections(pageId),
    // What is written here is compared again in the background a moment after it is saved.
    refetchInterval: 20_000,
  })
  const change = useMutation({
    mutationFn: (work: () => Promise<unknown>) => work(),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['connections'] })
      void client.invalidateQueries({ queryKey: ['tags'] })
    },
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  const dismiss = (kind: 'page' | 'tag', value: string, name: string) =>
    change.mutate(() => api.dismissSuggestion(pageId, kind, value, true), {
      onSuccess: () =>
        toast(`Orbit won’t suggest “${name}” here again`, {
          action: {
            label: 'Undo',
            run: () => change.mutate(() => api.dismissSuggestion(pageId, kind, value, false)),
          },
        }),
    })
  return { data, change: change.mutate, dismiss }
}

/** The tags of a page, and after them the ones Orbit suggests. */
export function PageTags({ pageId }: { pageId: string }) {
  const { data, change, dismiss } = useConnections(pageId)
  const model = useAiStatus().data?.ready ?? false
  const setPalette = useUi((s) => s.setPalette)
  const toast = useUi((s) => s.toast)
  const [ideas, setIdeas] = useState<string[]>([])
  const [thinking, setThinking] = useState(false)
  if (!data) return <div className="mt-2 h-7" />
  const save = (tags: string[]) => change(() => api.setPageTags(pageId, tags))
  const ask = async () => {
    setThinking(true)
    try {
      const found = await api.tagIdeas(pageId)
      setIdeas(found)
      if (!found.length) toast('No new tags came to mind')
    } catch (e) {
      toast((e as Error).message, { tone: 'error' })
    }
    setThinking(false)
  }
  const offered = [
    ...data.suggested_tags.map(({ name, because }) => ({
      name,
      why: because.length
        ? `Similar pages have it: ${because.join(', ')}`
        : 'This page mentions it',
      drop: () => dismiss('tag', name, name),
    })),
    ...ideas
      .filter((idea) => ![...data.tags, ...data.suggested_tags.map((t) => t.name)].includes(idea))
      .map((name) => ({
        name,
        why: 'Suggested by the local model',
        drop: () => setIdeas(ideas.filter((i) => i !== name)),
      })),
  ]
  return (
    <div className="mt-2 flex min-h-7 items-center">
      <TagEditor tags={data.tags} onSave={save} onOpen={(tag) => setPalette(true, `#${tag}`)}>
        {offered.map(({ name, why, drop }) => (
          <span
            key={name}
            title={why}
            className="flex items-center rounded-full border border-dashed border-faint/50 text-xs text-faint"
          >
            <button
              type="button"
              aria-label={`Add suggested tag ${name}`}
              onClick={() => save([...data.tags, name])}
              className="flex items-center gap-1 py-px pl-1.5 hover:text-ink"
            >
              <Plus size={11} /> {name}
            </button>
            <button
              type="button"
              aria-label={`Dismiss suggested tag ${name}`}
              onClick={drop}
              className="mr-1 ml-0.5 rounded p-0.5 hover:bg-hover hover:text-ink"
            >
              <X size={11} />
            </button>
          </span>
        ))}
      </TagEditor>
      {model && (
        <IconButton
          icon={Sparkles}
          label={thinking ? 'Thinking of tags…' : 'Suggest tags with AI'}
          disabled={thinking}
          onClick={() => void ask()}
          className={cx(
            'opacity-0 group-focus-within/head:opacity-100 group-hover/head:opacity-100',
            thinking && 'animate-pulse opacity-100',
          )}
        />
      )}
    </div>
  )
}

/** What this page is connected to, and what it might be. */
export function PageConnections({ pageId, className }: { pageId: string; className: string }) {
  const { data, change, dismiss } = useConnections(pageId)
  const { data: backlinks = [] } = useQuery({
    queryKey: ['backlinks', pageId],
    queryFn: () => api.backlinks(pageId),
  })
  const { connected = [], related = [] } = data ?? {}
  return (
    <div className={cx(className, 'min-h-32 pt-4 pb-24')}>
      <LinkedFiles kind="page" id={pageId} />
      {backlinks.length > 0 && (
        <Group
          title={`Linked from ${backlinks.length === 1 ? '1 page' : `${backlinks.length} pages`}`}
        >
          {backlinks.map((p) => (
            <Row key={p.id} page={p} />
          ))}
        </Group>
      )}
      {connected.length > 0 && (
        <Group title="Connected">
          {connected.map((p) => (
            <Row key={p.id} page={p}>
              <IconButton
                icon={Unlink}
                label={`Disconnect ${pageTitle(p)}`}
                onClick={() => change(() => api.connect(pageId, p.id, false))}
              />
            </Row>
          ))}
        </Group>
      )}
      {related.length > 0 && (
        <Group title="Possibly related">
          {related.map((p) => (
            <Suggested
              key={p.id}
              page={p}
              accept={() => change(() => api.connect(pageId, p.id, true))}
              dismiss={() => dismiss('page', p.id, pageTitle(p))}
            />
          ))}
        </Group>
      )}
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-4 border-t border-line pt-4">
      <h2 className="text-xs font-medium text-faint">{title}</h2>
      <ul className="mt-1.5 -ml-2">{children}</ul>
    </section>
  )
}

function Row({
  page,
  children,
}: {
  page: { id: string; title: string; icon: string | null }
  children?: ReactNode
}) {
  return (
    <li className="flex items-center gap-1">
      <Link
        to={`/pages/${page.id}`}
        className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-[13px] hover:bg-hover"
      >
        <PageIcon name={page.icon} /> <span className="truncate">{pageTitle(page)}</span>
      </Link>
      {children}
    </li>
  )
}

function Suggested({
  page,
  accept,
  dismiss,
}: {
  page: RelatedPage
  accept: () => void
  dismiss: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Row page={page}>
        <Button aria-expanded={open} onClick={() => setOpen(!open)} className="shadow-none">
          Why?
        </Button>
        <IconButton icon={Link2} label={`Connect ${pageTitle(page)}`} onClick={accept} />
        <IconButton icon={X} label={`Dismiss ${pageTitle(page)}`} onClick={dismiss} />
      </Row>
      {open && (
        <li className="mb-2 ml-2 space-y-2 rounded-md bg-side px-3 py-2.5 text-[13px] text-soft">
          <p>These passages are the most alike, comparing what they mean.</p>
          <Passage from="This page" text={page.here} />
          <Passage from={pageTitle(page)} text={page.there} />
          {page.shared_tags.length > 0 && <p>Both are tagged {page.shared_tags.join(', ')}.</p>}
        </li>
      )}
    </>
  )
}

function Passage({ from, text }: { from: string; text: string }) {
  return (
    <blockquote className="border-l-2 border-line pl-2.5">
      <span className="text-xs text-faint">{from}</span>
      <span className="line-clamp-3 whitespace-pre-line text-ink">{text || 'Only a title'}</span>
    </blockquote>
  )
}
