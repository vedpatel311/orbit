import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragMoveEvent,
} from '@dnd-kit/core'
import {
  ChevronRight,
  Copy,
  Ellipsis,
  FolderInput,
  PenLine,
  Plus,
  Star,
  Trash2,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, useParams } from 'react-router'

import { PageIcon } from '@/components/PageIcon'
import { IconButton, Menu, type MenuItem } from '@/components/ui'
import { useUi } from '@/stores/ui'
import type { PageSummary } from '@/types'
import { cx, pageTitle } from '@/utils'

import { MoveDialog, RenameDialog } from './PageDialogs'
import { buildTree, pathTo, resolveDrop, type DropZone, type TreeNode } from './tree'
import { usePageActions } from './usePages'

type Drop = { id: string; zone: DropZone }

export function PageTree({ pages }: { pages: PageSummary[] }) {
  const tree = useMemo(() => buildTree(pages), [pages])
  const { move } = usePageActions()
  const [dragged, setDragged] = useState<string | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)
  // A small distance keeps ordinary clicks from turning into drags.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  const onDragMove = ({ active, over, activatorEvent, delta }: DragMoveEvent) => {
    if (!over || over.id === active.id) return setDrop(null)
    const y = (activatorEvent as PointerEvent).clientY + delta.y
    const ratio = (y - over.rect.top) / over.rect.height
    const zone = ratio < 0.28 ? 'before' : ratio > 0.72 ? 'after' : 'inside'
    const id = String(over.id)
    setDrop(resolveDrop(pages, String(active.id), id, zone) ? { id, zone } : null)
  }
  const finish = () => {
    setDragged(null)
    setDrop(null)
  }
  const active = pages.find((p) => p.id === dragged)

  return (
    <DndContext
      sensors={sensors}
      onDragStart={(e) => setDragged(String(e.active.id))}
      onDragMove={onDragMove}
      onDragCancel={finish}
      onDragEnd={() => {
        const to = dragged && drop ? resolveDrop(pages, dragged, drop.id, drop.zone) : null
        if (dragged && to) move.mutate({ id: dragged, ...to })
        finish()
      }}
    >
      <ul aria-label="Pages">
        {tree.map((node) => (
          <TreeRow key={node.id} node={node} depth={0} pages={pages} drop={drop} />
        ))}
      </ul>
      <DragOverlay dropAnimation={null}>
        {active && (
          <div className="flex h-7 w-fit items-center gap-2 rounded-md border border-line bg-raised px-2 text-[13px] shadow-pop">
            <PageIcon name={active.icon} />
            {pageTitle(active)}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

function TreeRow({
  node,
  depth,
  pages,
  drop,
}: {
  node: TreeNode
  depth: number
  pages: PageSummary[]
  drop: Drop | null
}) {
  const { pageId } = useParams()
  const { expanded, setExpanded } = useUi()
  const { create } = usePageActions()
  const { setNodeRef: setDragRef, listeners, isDragging } = useDraggable({ id: node.id })
  const { setNodeRef: setDropRef } = useDroppable({ id: node.id })
  // Ancestors of the open page are shown unless they were closed by hand.
  const holdsOpenPage = useMemo(
    () => !!pageId && pageId !== node.id && pathTo(pages, pageId).some((p) => p.id === node.id),
    [pages, pageId, node.id],
  )
  const open = expanded[node.id] ?? holdsOpenPage
  const zone = drop?.id === node.id ? drop.zone : null
  const row = useRef<HTMLLIElement>(null)
  const isOpenPage = pageId === node.id
  // A page that was just made or found may be further down than the sidebar shows.
  useEffect(() => {
    if (isOpenPage) row.current?.firstElementChild?.scrollIntoView({ block: 'nearest' })
  }, [isOpenPage])

  return (
    <li ref={row}>
      <div
        ref={setDropRef}
        className={cx(
          'group relative flex h-7.5 scroll-my-1 items-center rounded-md pr-1',
          isOpenPage ? 'bg-bg shadow-lift dark:bg-active' : 'hover:bg-active/60',
          zone === 'inside' && 'bg-accent-soft ring-1 ring-accent',
          isDragging && 'opacity-40',
        )}
        style={{ paddingLeft: 4 + depth * 14 }}
      >
        {(zone === 'before' || zone === 'after') && (
          <span
            className={cx(
              'pointer-events-none absolute right-1 h-0.5 rounded bg-accent',
              zone === 'before' ? '-top-px' : '-bottom-px',
            )}
            style={{ left: 8 + depth * 14 }}
          />
        )}
        <button
          type="button"
          aria-label={open ? `Collapse ${pageTitle(node)}` : `Expand ${pageTitle(node)}`}
          aria-expanded={open}
          onClick={() => setExpanded(node.id, !open)}
          className={cx(
            'flex size-5 shrink-0 items-center justify-center rounded text-faint hover:bg-active',
            !node.children.length && 'invisible',
          )}
        >
          <ChevronRight size={13} className={cx('transition-transform', open && 'rotate-90')} />
        </button>
        <NavLink
          to={`/pages/${node.id}`}
          ref={setDragRef}
          {...listeners}
          draggable={false}
          className="flex h-full min-w-0 flex-1 items-center gap-2 pl-1 text-[13px]"
        >
          <PageIcon name={node.icon} />
          <span className={cx('truncate', !node.title && 'text-faint')}>{pageTitle(node)}</span>
        </NavLink>
        <div className="flex opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 has-data-[state=open]:opacity-100">
          <PageMenu
            page={node}
            trigger={
              <IconButton
                icon={Ellipsis}
                label={`Actions for ${pageTitle(node)}`}
                tip={false}
                className="size-6"
              />
            }
          />
          <IconButton
            icon={Plus}
            label={`Add a page inside ${pageTitle(node)}`}
            tip={false}
            className="size-6"
            onClick={() => create.mutate(node.id)}
          />
        </div>
      </div>
      {open && node.children.length > 0 && (
        <ul>
          {node.children.map((child) => (
            <TreeRow key={child.id} node={child} depth={depth + 1} pages={pages} drop={drop} />
          ))}
        </ul>
      )}
    </li>
  )
}

export function PageMenu({
  page,
  trigger,
  extra = [],
  align,
}: {
  page: PageSummary
  trigger: React.ReactNode
  extra?: MenuItem[]
  align?: 'start' | 'end'
}) {
  const [dialog, setDialog] = useState<'rename' | 'move' | null>(null)
  const { duplicate, favorite, trash } = usePageActions()
  return (
    <>
      <Menu
        trigger={trigger}
        align={align}
        items={[
          {
            label: page.is_favorite ? 'Remove from favourites' : 'Add to favourites',
            icon: Star,
            onSelect: () => favorite.mutate(page),
          },
          { label: 'Rename', icon: PenLine, onSelect: () => setDialog('rename') },
          { label: 'Duplicate', icon: Copy, onSelect: () => duplicate.mutate(page.id) },
          { label: 'Move to…', icon: FolderInput, onSelect: () => setDialog('move') },
          ...(extra.length ? (['separator', ...extra] as MenuItem[]) : []),
          'separator',
          {
            label: 'Move to trash',
            icon: Trash2,
            danger: true,
            onSelect: () => trash.mutate(page.id),
          },
        ]}
      />
      {dialog === 'rename' && <RenameDialog page={page} onClose={() => setDialog(null)} />}
      {dialog === 'move' && <MoveDialog page={page} onClose={() => setDialog(null)} />}
    </>
  )
}
