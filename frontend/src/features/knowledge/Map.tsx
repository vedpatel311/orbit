import '@xyflow/react/dist/base.css'

import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import { Folders, Hash } from 'lucide-react'
import { useMemo } from 'react'

import { PageIcon } from '@/components/PageIcon'
import type { GraphEdge, GraphNode } from '@/types'
import { cx } from '@/utils'

import { arrange } from './layout'

type Dot = Node<{ item: GraphNode; dim: boolean; busy: boolean }, 'dot'>
const nodeTypes = { dot: DotNode }

function DotNode({ data: { item, dim, busy }, selected }: NodeProps<Dot>) {
  return (
    <div
      data-color={item.color ?? undefined}
      className={cx(
        'flex max-w-44 items-center gap-1.5 rounded-full border bg-raised px-2.5 py-1 text-xs shadow-lift transition-opacity',
        item.kind === 'tag' && 'border-dashed text-soft',
        item.kind === 'project' ? 'border-tint font-semibold' : 'border-line',
        busy && item.kind === 'page' && 'font-medium',
        selected && 'ring-2 ring-accent',
        dim && 'opacity-20',
      )}
    >
      {/* Edges run between centres, behind the labels. */}
      <Handle type="target" position={Position.Top} className="orbit-centre" />
      <Handle type="source" position={Position.Top} className="orbit-centre" />
      {item.kind === 'page' && <PageIcon name={item.icon} size={13} />}
      {item.kind === 'project' && <Folders size={13} className="shrink-0 text-tint" />}
      {item.kind === 'tag' && <Hash size={12} className="shrink-0 text-faint" />}
      <span className="truncate">{item.title}</span>
    </div>
  )
}

export default function Map({
  nodes,
  edges,
  picked,
  lit,
  onPick,
}: {
  nodes: GraphNode[]
  edges: GraphEdge[]
  picked: string | null
  /** When given, everything else fades. */
  lit: Set<string> | null
  onPick: (id: string | null) => void
}) {
  const places = useMemo(() => arrange(nodes, edges), [nodes, edges])
  const count = useMemo(() => {
    const found: Record<string, number> = {}
    for (const { source, target } of edges)
      for (const id of [source, target]) found[id] = (found[id] ?? 0) + 1
    return found
  }, [edges])
  const dots: Dot[] = nodes.map((item) => ({
    id: item.id,
    type: 'dot',
    position: places.get(item.id)!,
    selected: item.id === picked,
    ariaLabel: `${item.title}, ${item.kind}`,
    data: { item, dim: !!lit && !lit.has(item.id), busy: (count[item.id] ?? 0) > 3 },
  }))
  const lines: Edge[] = edges.map(({ source, target, kind }) => {
    const dim = !!lit && !(lit.has(source) && lit.has(target))
    return {
      id: `${source}-${target}`,
      source,
      target,
      type: 'straight',
      focusable: false,
      style: {
        stroke: kind === 'suggested' ? 'var(--accent)' : 'var(--faint)',
        strokeDasharray: kind === 'suggested' ? '4 4' : undefined,
        opacity: dim ? 0.08 : 0.55,
      },
    }
  })
  return (
    <ReactFlow
      nodes={dots}
      edges={lines}
      nodeTypes={nodeTypes}
      nodeOrigin={[0.5, 0.5]}
      nodesDraggable={false}
      nodesConnectable={false}
      onNodeClick={(_, node) => onPick(node.id)}
      onNodesChange={(changes) => {
        // Enter on a focused node selects it.
        for (const change of changes)
          if (change.type === 'select' && change.selected) onPick(change.id)
      }}
      onPaneClick={() => onPick(null)}
      fitView
      fitViewOptions={{ padding: '10%', maxZoom: 1.1 }}
      minZoom={0.15}
      maxZoom={2}
      onlyRenderVisibleElements
      deleteKeyCode={null}
    >
      <Background gap={24} color="var(--line)" />
      <Controls showInteractive={false} />
    </ReactFlow>
  )
}
