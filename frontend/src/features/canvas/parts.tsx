import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  NodeResizer,
  Position,
  useInternalNode,
  type Edge,
  type EdgeProps,
  type InternalNode,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import { Check, X } from 'lucide-react'
import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'

import { PageIcon } from '@/components/PageIcon'
import { fileUrl } from '@/services/api'
import type { CanvasCard, CanvasLink, PageBrief } from '@/types'
import { cx } from '@/utils'

export type CardNode = Node<{ card: CanvasCard; page: PageBrief | undefined; editing: boolean }>
export type LinkEdge = Edge<{ link: CanvasLink; suggested: boolean }>

export type Hands = {
  edit: (id: string | null) => void
  write: (id: string, text: string, height?: number) => void
  startResize: () => void
  stopResize: () => void
  label: (id: string, text: string) => void
  unlink: (id: string) => void
  keep: (id: string) => void
  dismiss: (id: string) => void
}
export const HandsContext = createContext<Hands>(null!)

const SIDES = [Position.Top, Position.Right, Position.Bottom, Position.Left]

function Frame({ node, children }: { node: NodeProps<CardNode>; children: React.ReactNode }) {
  const hands = useContext(HandsContext)
  return (
    <>
      <NodeResizer
        isVisible={node.selected}
        minWidth={80}
        minHeight={36}
        onResizeStart={hands.startResize}
        onResizeEnd={hands.stopResize}
        lineClassName="orbit-resize-line"
        handleClassName="orbit-resize"
      />
      {children}
      {SIDES.map((side) => (
        <Handle key={side} id={side} type="source" position={side} className="orbit-dot" />
      ))}
    </>
  )
}

function Writing({ card, className }: { card: CanvasCard; className?: string }) {
  const hands = useContext(HandsContext)
  const [text, setText] = useState(card.text)
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    // The card may still be hidden while the canvas measures it.
    const wait = requestAnimationFrame(() => ref.current?.focus())
    return () => cancelAnimationFrame(wait)
  }, [])
  return (
    <textarea
      ref={ref}
      aria-label="Card text"
      maxLength={10_000}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.target.setSelectionRange(text.length, text.length)}
      onBlur={(e) => {
        const needed = e.target.scrollHeight
        hands.write(card.id, text.trim(), needed > card.h ? needed + 4 : undefined)
        hands.edit(null)
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey)))
          e.currentTarget.blur()
      }}
      className={cx(
        'nodrag nowheel nopan block size-full resize-none bg-transparent outline-none',
        className,
      )}
    />
  )
}

export function TextCard(node: NodeProps<CardNode>) {
  const { card, editing } = node.data
  const box = 'px-3 py-2.5 text-[13px] leading-5'
  return (
    <Frame node={node}>
      <div
        data-color={card.color ?? undefined}
        className={cx(
          'size-full overflow-hidden rounded-lg shadow-lift',
          card.color ? 'tinted' : 'bg-raised',
          node.selected && 'ring-2 ring-accent',
        )}
      >
        {editing ? (
          <Writing card={card} className={box} />
        ) : (
          <div className={cx(box, 'size-full overflow-hidden break-words whitespace-pre-wrap')}>
            {card.text || <span className="text-faint">Empty card</span>}
          </div>
        )}
      </div>
    </Frame>
  )
}

export function PageCard(node: NodeProps<CardNode>) {
  const { page } = node.data
  return (
    <Frame node={node}>
      <div
        className={cx(
          'size-full overflow-hidden rounded-lg border border-line bg-raised px-3 py-2.5 text-[13px] leading-5 shadow-lift',
          node.selected && 'ring-2 ring-accent',
        )}
      >
        {page ? (
          <>
            <p className="flex items-center gap-1.5 font-semibold">
              <PageIcon name={page.icon} size={14} />
              <span className="truncate">{page.title || 'Untitled'}</span>
            </p>
            <p className="mt-0.5 text-xs leading-[18px] text-soft">{page.text}</p>
          </>
        ) : (
          <p className="text-faint">This page was deleted.</p>
        )}
      </div>
    </Frame>
  )
}

export function ImageCard(node: NodeProps<CardNode>) {
  const { card } = node.data
  return (
    <Frame node={node}>
      <img
        src={fileUrl(card.file_id!)}
        alt={card.text}
        draggable={false}
        className={cx(
          'size-full rounded-lg object-cover shadow-lift',
          node.selected && 'ring-2 ring-accent',
        )}
      />
    </Frame>
  )
}

export function GroupCard(node: NodeProps<CardNode>) {
  const { card, editing } = node.data
  return (
    <Frame node={node}>
      <div
        data-color={card.color ?? undefined}
        className={cx(
          'size-full rounded-xl border',
          card.color ? 'border-tint' : 'border-line bg-hover/40',
          node.selected && 'ring-2 ring-accent',
        )}
      >
        <div className="h-9 px-3 pt-2 text-[13px] font-semibold">
          {editing ? (
            <Writing card={{ ...card, h: Infinity }} />
          ) : (
            <span className={cx('block truncate', !card.text && 'text-faint')}>
              {card.text || 'Group'}
            </span>
          )}
        </div>
      </div>
    </Frame>
  )
}

/** The middle of the side that faces the other card. */
function facing(node: InternalNode, other: InternalNode) {
  const box = (n: InternalNode) => {
    const [w, h] = [n.measured.width ?? 0, n.measured.height ?? 0]
    const { x, y } = n.internals.positionAbsolute
    return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 }
  }
  const [a, b] = [box(node), box(other)]
  const [dx, dy] = [b.cx - a.cx, b.cy - a.cy]
  if (Math.abs(dx) * (a.h + b.h) > Math.abs(dy) * (a.w + b.w))
    return dx > 0
      ? { x: a.x + a.w, y: a.cy, side: Position.Right }
      : { x: a.x, y: a.cy, side: Position.Left }
  return dy > 0
    ? { x: a.cx, y: a.y + a.h, side: Position.Bottom }
    : { x: a.cx, y: a.y, side: Position.Top }
}

export function Line({ source, target, data, selected, markerEnd }: EdgeProps<LinkEdge>) {
  const hands = useContext(HandsContext)
  const [from, to] = [useInternalNode(source), useInternalNode(target)]
  if (!from || !to || !data) return null
  const [a, b] = [facing(from, to), facing(to, from)]
  const [path, x, y] = getBezierPath({
    sourceX: a.x,
    sourceY: a.y,
    sourcePosition: a.side,
    targetX: b.x,
    targetY: b.y,
    targetPosition: b.side,
  })
  const { link, suggested } = data
  const small = 'rounded p-0.5 text-faint hover:bg-hover hover:text-ink'
  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        interactionWidth={18}
        style={{
          stroke: suggested || selected ? 'var(--accent)' : 'var(--faint)',
          strokeWidth: 1.5,
          strokeDasharray: suggested ? '5 4' : undefined,
        }}
      />
      {(suggested || selected || link.label) && (
        <EdgeLabelRenderer>
          <div
            style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
            className={cx(
              'nodrag nopan pointer-events-auto absolute flex items-center gap-0.5 rounded-md bg-raised px-1.5 py-0.5 text-xs',
              suggested || selected ? 'z-10 shadow-lift' : 'text-soft',
            )}
          >
            {suggested ? (
              <>
                <span className="mr-0.5">{link.label}</span>
                <button
                  type="button"
                  aria-label={`Keep the connection “${link.label}”`}
                  onClick={() => hands.keep(link.id)}
                  className={small}
                >
                  <Check size={13} />
                </button>
                <button
                  type="button"
                  aria-label={`Dismiss the connection “${link.label}”`}
                  onClick={() => hands.dismiss(link.id)}
                  className={small}
                >
                  <X size={13} />
                </button>
              </>
            ) : selected ? (
              <>
                <input
                  aria-label="Label of the line"
                  placeholder="Label"
                  maxLength={200}
                  defaultValue={link.label}
                  onBlur={(e) => hands.label(link.id, e.target.value.trim())}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
                  }}
                  className="w-28 bg-transparent outline-none placeholder:text-faint"
                />
                <button
                  type="button"
                  aria-label="Remove the line"
                  // Before the label loses focus and is saved.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => hands.unlink(link.id)}
                  className={small}
                >
                  <X size={13} />
                </button>
              </>
            ) : (
              link.label
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
