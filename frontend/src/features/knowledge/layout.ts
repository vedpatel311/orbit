import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force'

import type { GraphEdge, GraphNode } from '@/types'

export type Point = { x: number; y: number }

/** Places connected things near each other. The same graph always gets the same picture. */
export function arrange(nodes: GraphNode[], edges: GraphEdge[]): Map<string, Point> {
  const bodies: (SimulationNodeDatum & { id: string; room: number })[] = nodes.map(
    ({ id, title }) => ({
      id,
      // Half a label's width, so that labels don't cover each other.
      room: Math.min(92, 26 + title.length * 3.4),
    }),
  )
  const links: SimulationLinkDatum<(typeof bodies)[number]>[] = edges.map(({ source, target }) => ({
    source,
    target,
  }))
  forceSimulation(bodies)
    .force(
      'link',
      forceLink<(typeof bodies)[number], (typeof links)[number]>(links)
        .id((body) => body.id)
        .distance(110),
    )
    .force('charge', forceManyBody().strength(-380).distanceMax(700))
    .force('collide', forceCollide<(typeof bodies)[number]>((body) => body.room).iterations(3))
    // Wide screens: things without connections stay near instead of drifting off.
    .force('x', forceX(0).strength(0.05))
    .force('y', forceY(0).strength(0.09))
    .stop()
    .tick(250)
  return new Map(bodies.map(({ id, x, y }) => [id, { x: x ?? 0, y: y ?? 0 }]))
}

/** The part of the graph that is shown: chosen kinds, and only tags and projects in use. */
export function visible(
  graph: { nodes: GraphNode[]; edges: GraphEdge[] },
  show: { projects: boolean; tags: boolean; suggestions: boolean },
) {
  const edges = graph.edges.filter(
    ({ kind }) =>
      (kind !== 'project' || show.projects) &&
      (kind !== 'tag' || show.tags) &&
      (kind !== 'suggested' || show.suggestions),
  )
  const joined = new Set(edges.flatMap(({ source, target }) => [source, target]))
  return { edges, nodes: graph.nodes.filter((n) => n.kind === 'page' || joined.has(n.id)) }
}
