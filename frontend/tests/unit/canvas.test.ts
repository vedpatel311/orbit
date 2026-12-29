import { describe, expect, it } from 'vitest'

import {
  addIdeas,
  addMindMap,
  arrangeGroups,
  newCard,
  within,
  type Doc,
} from '@/features/canvas/layout'
import type { CanvasCard } from '@/types'

const overlaps = (a: CanvasCard, b: CanvasCard) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const collisions = (cards: CanvasCard[]) =>
  cards.flatMap((a, n) => cards.slice(n + 1).filter((b) => a.kind === b.kind && overlaps(a, b)))
const doc = (count: number): Doc => ({
  cards: Array.from({ length: count }, (_, n) => newCard({ id: `c${n}`, y: n * 110 })),
  links: [],
})

describe('arranging a canvas', () => {
  it('frames each group around its own cards and nothing else', () => {
    const groups = [
      { name: 'A', cards: ['c0', 'c1', 'c2', 'c3', 'c4', 'c5'] },
      { name: 'B', cards: ['c6'] },
      { name: 'C', cards: ['c7', 'c8'] },
      { name: 'D', cards: ['c9'] },
    ]
    const done = arrangeGroups(doc(10), groups)
    expect(collisions(done.cards)).toEqual([])
    for (const g of groups) {
      const frame = done.cards.find((c) => c.text === g.name)!
      expect(within(done.cards, frame).map((c) => c.id)).toEqual(g.cards)
    }
    // Doing it again replaces the frames.
    const again = arrangeGroups(done, groups.slice(0, 2).concat(groups.slice(2)))
    expect(again.cards.filter((c) => c.kind === 'group')).toHaveLength(4)
  })

  it('puts ideas beside their card without covering anything', () => {
    const ideas = [0, 0, 1, 1, 2].map((n, i) => ({ text: `idea ${i}`, parent: `c${n}` }))
    const done = addIdeas(doc(3), [...ideas, { text: 'lost', parent: 'gone' }])
    expect(done.cards).toHaveLength(8)
    expect(done.links).toHaveLength(5)
    expect(collisions(done.cards)).toEqual([])
  })

  it('draws a mind map as a tree beside what was there', () => {
    const branches = [
      { text: 'One', children: ['a', 'b', 'c'] },
      { text: 'Two', children: [] },
      { text: 'Three', children: ['d'] },
    ]
    const done = addMindMap(doc(2), { title: 'Page', branches }, 'p')
    expect(done.cards).toHaveLength(2 + 1 + 3 + 4)
    expect(done.links).toHaveLength(3 + 4)
    expect(collisions(done.cards.map((c) => ({ ...c, kind: 'text' as const })))).toEqual([])
  })
})
