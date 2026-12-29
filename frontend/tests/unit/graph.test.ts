import { expect, test } from 'vitest'

import { arrange, visible } from '@/features/knowledge/layout'
import type { GraphEdge, GraphNode } from '@/types'

const node = (id: string, kind: GraphNode['kind'] = 'page'): GraphNode => ({
  id,
  kind,
  title: id,
  icon: null,
  color: null,
})
const edge = (source: string, target: string, kind: GraphEdge['kind']): GraphEdge => ({
  source,
  target,
  kind,
  score: null,
})
const graph = {
  nodes: [node('a'), node('b'), node('c'), node('t', 'tag')],
  edges: [edge('a', 'b', 'link'), edge('a', 't', 'tag'), edge('b', 'c', 'suggested')],
}

test('hiding a kind removes its lines and what only they held', () => {
  const { nodes, edges } = visible(graph, { projects: true, tags: false, suggestions: false })
  expect(edges.map((e) => e.kind)).toEqual(['link'])
  expect(nodes.map((n) => n.id)).toEqual(['a', 'b', 'c'])
})

test('the same graph is always drawn the same, with connected things closer', () => {
  const first = arrange(graph.nodes, graph.edges.slice(0, 1))
  expect(arrange(graph.nodes, graph.edges.slice(0, 1))).toEqual(first)
  const between = (x: string, y: string) =>
    Math.hypot(first.get(x)!.x - first.get(y)!.x, first.get(x)!.y - first.get(y)!.y)
  expect(between('a', 'b')).toBeLessThan(between('a', 'c'))
})
