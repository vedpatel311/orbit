import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link2, Waypoints, X } from 'lucide-react'
import { lazy, Suspense, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'

import { inputClass } from '@/components/fields'
import { Button, Empty, IconButton, Problem } from '@/components/ui'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { GraphEdge, GraphNode } from '@/types'
import { cx } from '@/utils'

import { visible } from './layout'

const Map = lazy(() => import('./Map'))

const KINDS = { projects: 'Projects', tags: 'Tags', suggestions: 'Suggestions' }

/** Why two things are connected, seen from the first. */
function reason({ kind, source, score }: GraphEdge, from: string) {
  if (kind === 'link') return source === from ? 'This page links to it' : 'It links to this page'
  if (kind === 'connected') return 'You connected them'
  if (kind === 'inside')
    return source === from ? 'It is inside this page' : 'This page is inside it'
  if (kind === 'project') return 'The page belongs to the project'
  if (kind === 'tag') return 'The page has the tag'
  return `Suggested: they say similar things (${Math.round((score ?? 0) * 100)}% alike)`
}

export function KnowledgePage() {
  const graph = useQuery({ queryKey: ['graph'], queryFn: api.graph })
  const [show, setShow] = useState({ projects: true, tags: true, suggestions: true })
  const [picked, setPicked] = useState<string | null>(null)
  const [topic, setTopic] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const shown = useMemo(
    () => (graph.data ? visible(graph.data, show) : { nodes: [], edges: [] }),
    [graph.data, show],
  )
  const topics = graph.data?.topics ?? []
  const node = shown.nodes.find((n) => n.id === picked) ?? null
  const text = search.trim().toLowerCase()
  const lit = useMemo(() => {
    if (node) {
      const near = shown.edges.filter((e) => e.source === node.id || e.target === node.id)
      return new Set([node.id, ...near.flatMap((e) => [e.source, e.target])])
    }
    if (text)
      return new Set(
        shown.nodes.filter((n) => n.title.toLowerCase().includes(text)).map((n) => n.id),
      )
    const members = topic === null ? undefined : graph.data?.topics[topic]?.page_ids
    return members ? new Set(members) : null
  }, [node, shown, text, topic, graph.data])

  return (
    <>
      <TopBar current="Knowledge" heading>
        <div role="group" aria-label="Show" className="flex gap-0.5">
          {(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={show[kind]}
              onClick={() => setShow({ ...show, [kind]: !show[kind] })}
              className={cx(
                'h-7 rounded-md px-2.5 text-[13px]',
                show[kind] ? 'bg-active font-medium' : 'text-faint hover:bg-hover hover:text-ink',
              )}
            >
              {KINDS[kind]}
            </button>
          ))}
        </div>
      </TopBar>
      {graph.error && <Problem error={graph.error} retry={() => void graph.refetch()} />}
      {graph.data && !graph.data.nodes.some((n) => n.kind === 'page') && (
        <Empty title="Nothing to connect yet" icon={Waypoints}>
          Once you have pages, this shows how they, your projects and your tags belong together.
        </Empty>
      )}
      {shown.nodes.length > 0 && (
        <div className="flex min-h-0 flex-1 max-md:flex-col">
          <div className="relative min-h-0 min-w-0 flex-1">
            <Suspense fallback={null}>
              <Map {...shown} picked={node?.id ?? null} lit={lit} onPick={setPicked} />
            </Suspense>
          </div>
          <aside
            aria-label="About the selection"
            className="w-72 shrink-0 overflow-y-auto border-l border-line p-4 text-[13px] max-md:h-64 max-md:w-full max-md:border-t max-md:border-l-0"
          >
            {node ? (
              <Selected
                node={node}
                nodes={shown.nodes}
                edges={shown.edges}
                pick={setPicked}
                close={() => setPicked(null)}
              />
            ) : (
              <>
                <input
                  type="search"
                  aria-label="Find in the graph"
                  placeholder="Find"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || !text) return
                    const hit = shown.nodes.find((n) => n.title.toLowerCase().includes(text))
                    if (hit) setPicked(hit.id)
                  }}
                  className={cx(inputClass, 'w-full')}
                />
                {topics.length > 0 && (
                  <>
                    <h2 className="mt-5 mb-1 text-xs font-medium text-faint">Topics</h2>
                    <ul className="-mx-2">
                      {topics.map(({ name, page_ids }, i) => (
                        <li key={name}>
                          <button
                            type="button"
                            aria-pressed={topic === i}
                            onClick={() => setTopic(topic === i ? null : i)}
                            className={cx(
                              'flex w-full gap-2 rounded-md px-2 py-1.5 text-left',
                              topic === i ? 'bg-active' : 'hover:bg-hover',
                            )}
                          >
                            <span className="flex-1">{name}</span>
                            <span className="text-xs text-faint tabular-nums">
                              {page_ids.length}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-xs text-faint">
                      Pages that say similar things, named by the words they share.
                    </p>
                  </>
                )}
                <p className="mt-5 text-xs text-faint">
                  Solid lines are connections you made. Dashed ones are Orbit’s suggestions. Pick
                  something to see why it is connected.
                  {!!graph.data?.left_out &&
                    ` ${graph.data.left_out} older pages are not in the picture.`}
                </p>
              </>
            )}
          </aside>
        </div>
      )}
    </>
  )
}

function Selected({
  node,
  nodes,
  edges,
  pick,
  close,
}: {
  node: GraphNode
  nodes: GraphNode[]
  edges: GraphEdge[]
  pick: (id: string) => void
  close: () => void
}) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const { toast, setPalette } = useUi()
  const decide = useMutation({
    mutationFn: ({ other, accept }: { other: string; accept: boolean }) =>
      accept
        ? api.connect(node.id, other, true)
        : api.dismissSuggestion(node.id, 'page', other, true),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['graph'] })
      void client.invalidateQueries({ queryKey: ['connections'] })
    },
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  const near = edges
    .filter((e) => e.source === node.id || e.target === node.id)
    .map((edge) => {
      const id = edge.source === node.id ? edge.target : edge.source
      return { edge, other: nodes.find((n) => n.id === id)! }
    })
    .sort((a, b) => Number(a.edge.kind === 'suggested') - Number(b.edge.kind === 'suggested'))
  return (
    <>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-faint">
            {{ page: 'Page', project: 'Project', tag: 'Tag' }[node.kind]}
          </p>
          <h2 className="text-[15px] font-semibold break-words">{node.title}</h2>
        </div>
        <IconButton icon={X} label="Close" onClick={close} />
      </div>
      <Button
        className="mt-3"
        onClick={() => {
          if (node.kind === 'tag') setPalette(true, `#${node.title}`)
          else navigate(`/${node.kind}s/${node.id}`)
        }}
      >
        {node.kind === 'tag' ? 'Find what has it' : 'Open'}
      </Button>
      <h3 className="mt-5 text-xs font-medium text-faint">
        {near.length ? 'Connected to' : 'Not connected to anything yet'}
      </h3>
      <ul className="mt-1 space-y-2.5">
        {near.map(({ edge, other }) => (
          <li key={other.id} className="flex items-start gap-1">
            <div className="min-w-0 flex-1">
              <button
                type="button"
                className="block max-w-full truncate text-left hover:underline"
                onClick={() => pick(other.id)}
              >
                {other.title}
              </button>
              <p className="text-xs text-faint">{reason(edge, node.id)}</p>
            </div>
            {edge.kind === 'suggested' && (
              <>
                <IconButton
                  icon={Link2}
                  label={`Connect ${other.title}`}
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ other: other.id, accept: true })}
                />
                <IconButton
                  icon={X}
                  label={`Dismiss ${other.title}`}
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ other: other.id, accept: false })}
                />
              </>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
