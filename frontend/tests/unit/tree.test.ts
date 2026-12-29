import { expect, test } from 'vitest'

import { buildTree, pathTo, resolveDrop } from '@/features/pages/tree'
import type { PageSummary } from '@/types'

const page = (id: string, parent_id: string | null, position: number) =>
  ({ id, parent_id, position, title: id }) as PageSummary
// a > (b > d), c
const pages = [page('c', null, 1), page('d', 'b', 0), page('a', null, 0), page('b', 'a', 0)]

test('builds an ordered tree and paths', () => {
  const tree = buildTree(pages)
  expect(tree.map((n) => n.id)).toEqual(['a', 'c'])
  expect(tree[0]!.children[0]!.children[0]!.id).toBe('d')
  expect(pathTo(pages, 'd').map((p) => p.id)).toEqual(['a', 'b', 'd'])
})

test('resolves drops and refuses to put a page inside itself', () => {
  expect(resolveDrop(pages, 'c', 'a', 'before')).toEqual({ parentId: null, index: 0 })
  expect(resolveDrop(pages, 'c', 'a', 'after')).toEqual({ parentId: null, index: 1 })
  expect(resolveDrop(pages, 'a', 'c', 'after')).toEqual({ parentId: null, index: 1 })
  expect(resolveDrop(pages, 'c', 'a', 'inside')).toEqual({ parentId: 'a', index: 1 })
  expect(resolveDrop(pages, 'a', 'd', 'inside')).toBeNull()
  expect(resolveDrop(pages, 'a', 'a', 'after')).toBeNull()
})
