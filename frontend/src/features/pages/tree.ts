import type { PageSummary } from '@/types'

export type TreeNode = PageSummary & { children: TreeNode[] }
export type DropZone = 'before' | 'inside' | 'after'

export function buildTree(pages: PageSummary[]): TreeNode[] {
  const nodes = new Map(pages.map((p) => [p.id, { ...p, children: [] as TreeNode[] }]))
  const roots: TreeNode[] = []
  for (const node of nodes.values()) {
    const parent = node.parent_id ? nodes.get(node.parent_id) : undefined
    ;(parent ? parent.children : roots).push(node)
  }
  const sort = (list: TreeNode[]) => {
    list.sort((a, b) => a.position - b.position)
    list.forEach((n) => sort(n.children))
  }
  sort(roots)
  return roots
}

/** The page's ancestors from the top down, ending with the page itself. */
export function pathTo(pages: PageSummary[], id: string): PageSummary[] {
  const byId = new Map(pages.map((p) => [p.id, p]))
  const path: PageSummary[] = []
  for (
    let page = byId.get(id);
    page && !path.includes(page);
    page = byId.get(page.parent_id ?? '')
  ) {
    path.unshift(page)
  }
  return path
}

export function isWithin(pages: PageSummary[], id: string, ancestorId: string) {
  return pathTo(pages, id).some((p) => p.id === ancestorId)
}

/** Where a dropped page should go, or null if the drop makes no sense. */
export function resolveDrop(
  pages: PageSummary[],
  draggedId: string,
  targetId: string,
  zone: DropZone,
): { parentId: string | null; index: number } | null {
  if (isWithin(pages, targetId, draggedId)) return null
  const target = pages.find((p) => p.id === targetId)
  if (!target) return null
  const siblingsOf = (parentId: string | null) =>
    pages
      .filter((p) => p.parent_id === parentId && p.id !== draggedId)
      .sort((a, b) => a.position - b.position)
  if (zone === 'inside') return { parentId: targetId, index: siblingsOf(targetId).length }
  const at = siblingsOf(target.parent_id).findIndex((p) => p.id === targetId)
  return { parentId: target.parent_id, index: zone === 'before' ? at : at + 1 }
}
