import type { CanvasCard, CanvasLink, CardGroup, MindMap } from '@/types'

export type Doc = { cards: CanvasCard[]; links: CanvasLink[] }
type Box = Pick<CanvasCard, 'x' | 'y' | 'w' | 'h'>

const GAP = 24
export const newId = () => crypto.randomUUID().replaceAll('-', '')

export const newCard = (card: Partial<CanvasCard>): CanvasCard => ({
  id: newId(),
  kind: 'text',
  x: 0,
  y: 0,
  w: 220,
  h: 96,
  text: '',
  color: null,
  page_id: null,
  file_id: null,
  ...card,
})
export const newLink = (source: string, target: string, label = ''): CanvasLink => ({
  id: newId(),
  source,
  target,
  label,
})

/** The cards whose middle lies in a group. They move along with it. */
export const within = (cards: CanvasCard[], group: Box) =>
  cards.filter((c) => {
    const [x, y] = [c.x + c.w / 2, c.y + c.h / 2]
    return (
      c.kind !== 'group' &&
      x >= group.x &&
      x <= group.x + group.w &&
      y >= group.y &&
      y <= group.y + group.h
    )
  })

export function bounds(cards: Box[]): Box {
  const x = Math.min(...cards.map((c) => c.x))
  const y = Math.min(...cards.map((c) => c.y))
  return {
    x,
    y,
    w: Math.max(...cards.map((c) => c.x + c.w)) - x,
    h: Math.max(...cards.map((c) => c.y + c.h)) - y,
  }
}

/** Where new things can go without covering anything. */
export function freeSpot(cards: CanvasCard[]) {
  if (!cards.length) return { x: 0, y: 0 }
  const all = bounds(cards)
  return { x: all.x + all.w + GAP * 4, y: all.y }
}

/** Moves a box down until it covers no card. */
function clear(box: Box, cards: Box[]): Box {
  const spot = { ...box }
  for (;;) {
    const hit = cards.find(
      (c) =>
        spot.x < c.x + c.w + 8 &&
        spot.x + spot.w + 8 > c.x &&
        spot.y < c.y + c.h + 8 &&
        spot.y + spot.h + 8 > c.y,
    )
    if (!hit) return spot
    spot.y = hit.y + hit.h + 12
  }
}

/** Puts cards in named frames, side by side. Frames that lose all their cards go. */
export function arrangeGroups(doc: Doc, groups: CardGroup[]): Doc {
  const moving = new Set(groups.flatMap((g) => g.cards))
  const emptied = new Set(
    doc.cards
      .filter((c) => c.kind === 'group')
      .filter((g) => {
        const inside = within(doc.cards, g)
        return inside.length > 0 && inside.every((c) => moving.has(c.id))
      })
      .map((g) => g.id),
  )
  const staying = doc.cards.filter((c) => !moving.has(c.id) && !emptied.has(c.id))
  const chosen = doc.cards.filter((c) => moving.has(c.id))
  const start = staying.length ? freeSpot(staying) : bounds(chosen)
  const frames: CanvasCard[] = []
  const placed = new Map<string, CanvasCard>()
  let [x, y, tallest] = [start.x, start.y, 0]
  groups.forEach((group, n) => {
    const cards = group.cards.flatMap((id) => chosen.find((c) => c.id === id) ?? [])
    const columns = cards.length > 4 ? 2 : 1
    const width = Math.max(...cards.map((c) => c.w))
    const heights = Array<number>(columns).fill(44)
    for (const card of cards) {
      const column = heights.indexOf(Math.min(...heights))
      placed.set(card.id, {
        ...card,
        x: x + GAP + column * (width + 16),
        y: y + heights[column]!,
      })
      heights[column]! += card.h + 28
    }
    const frame = newCard({
      kind: 'group',
      text: group.name,
      x,
      y,
      w: columns * (width + 16) - 16 + GAP * 2,
      h: Math.max(...heights) - 4,
    })
    frames.push(frame)
    tallest = Math.max(tallest, frame.h)
    x += frame.w + GAP
    if (n % 3 === 2) {
      x = start.x
      y += tallest + GAP
      tallest = 0
    }
  })
  return {
    ...doc,
    cards: [
      ...frames,
      ...doc.cards.filter((c) => !emptied.has(c.id)).map((c) => placed.get(c.id) ?? c),
    ],
  }
}

/** Small cards to the right of the card each idea came from. */
export function addIdeas(doc: Doc, ideas: { text: string; parent: string | null }[]): Doc {
  const cards = [...doc.cards]
  const links = [...doc.links]
  for (const { text, parent } of ideas) {
    const from = doc.cards.find((c) => c.id === parent)
    if (!from) continue
    const spot = { x: from.x + from.w + 72, y: from.y, w: 180, h: 44 }
    const solid = cards.filter((c) => c.kind !== 'group')
    const card = newCard({ ...clear(spot, solid), text, color: 'violet' })
    cards.push(card)
    links.push(newLink(from.id, card.id))
  }
  return { cards, links }
}

/** A tree from left to right: the page, its topics, and what it says about each. */
export function addMindMap(doc: Doc, map: MindMap, pageId: string): Doc {
  const { x, y } = freeSpot(doc.cards)
  const [row, leaf] = [76, { w: 260, h: 60 }]
  const cards: CanvasCard[] = []
  const links: CanvasLink[] = []
  const root = newCard({ kind: 'page', page_id: pageId, x, w: 220, h: 96 })
  let next = y
  for (const branch of map.branches) {
    const rows = Math.max(1, branch.children.length)
    const topic = newCard({
      text: branch.text,
      color: 'blue',
      x: x + 300,
      y: next + ((rows - 1) * row) / 2,
      w: 200,
      h: 48,
    })
    cards.push(topic)
    links.push(newLink(root.id, topic.id))
    branch.children.forEach((text, n) => {
      const point = newCard({ text, x: x + 570, y: next + n * row, ...leaf })
      cards.push(point)
      links.push(newLink(topic.id, point.id))
    })
    next += rows * row + 16
  }
  root.y = y + (next - 16 - y - root.h) / 2
  return { cards: [...doc.cards, root, ...cards], links: [...doc.links, ...links] }
}
