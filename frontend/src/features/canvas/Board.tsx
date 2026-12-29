import '@xyflow/react/dist/base.css'

import {
  Background,
  ConnectionMode,
  Controls,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useReactFlow,
  type NodeChange,
} from '@xyflow/react'
import {
  BoxSelect,
  Copy,
  FilePlus2,
  Image as ImageIcon,
  LoaderCircle,
  Maximize2,
  Network,
  Redo2,
  Sparkles,
  SquarePlus,
  StickyNote,
  Tags,
  Trash2,
  Undo2,
  Waypoints,
  Group as GroupIcon,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'

import { inputClass } from '@/components/fields'
import { PageIcon } from '@/components/PageIcon'
import { Button, Dialog, IconButton, Menu, type MenuItem } from '@/components/ui'
import { useAiStatus } from '@/features/assistant/useAi'
import { COLORS } from '@/features/databases/logic'
import { usePages } from '@/features/pages/usePages'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Canvas, CanvasCard, CanvasLink } from '@/types'
import { cx, pageTitle } from '@/utils'

import {
  addIdeas,
  addMindMap,
  arrangeGroups,
  bounds,
  newCard,
  newId,
  newLink,
  within,
  type Doc,
} from './layout'
import {
  GroupCard,
  HandsContext,
  ImageCard,
  Line,
  PageCard,
  TextCard,
  type CardNode,
  type Hands,
  type LinkEdge,
} from './parts'
import { useDoc } from './useCanvas'

const nodeTypes = { text: TextCard, page: PageCard, image: ImageCard, frame: GroupCard }
const edgeTypes = { line: Line }
const NAMES = { text: 'Card', page: 'Page', image: 'Image', group: 'Group' }
const SAVED = {
  saved: 'Saved',
  saving: 'Saving…',
  error: 'Not saved yet, trying again',
  conflict: '',
}

export default function Board(props: { canvas: Canvas }) {
  return (
    <ReactFlowProvider>
      <Surface {...props} />
    </ReactFlowProvider>
  )
}

const viewKey = (id: string) => `orbit-canvas-view-${id}`
function readView(id: string) {
  try {
    return JSON.parse(localStorage.getItem(viewKey(id)) ?? 'null') as {
      x: number
      y: number
      zoom: number
    } | null
  } catch {
    return null
  }
}

function Surface({ canvas }: { canvas: Canvas }) {
  const work = useDoc(canvas)
  const { doc, change } = work
  const flow = useReactFlow()
  const navigate = useNavigate()
  const toast = useUi((s) => s.toast)
  const model = useAiStatus().data?.ready ?? false
  const titles = usePages().data
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [line, setLine] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [ideas, setIdeas] = useState<CanvasLink[]>([])
  const [picking, setPicking] = useState<'card' | 'map' | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [view] = useState(() => readView(canvas.id))
  const area = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  // What each dragged group takes along, fixed when the drag starts.
  const carried = useRef<Map<string, Set<string>> | null>(null)
  const resizing = useRef(false)

  const onError = (e: Error) => toast(e.message, { tone: 'error' })
  const select = (ids: string[]) => setSelected(new Set(ids))
  const focus = () => area.current?.focus({ preventScroll: true })
  useEffect(focus, [])
  const show = (cards: CanvasCard[]) =>
    void flow.fitBounds((({ x, y, w, h }) => ({ x, y, width: w, height: h }))(bounds(cards)), {
      padding: '10%',
      duration: 300,
    })
  const middle = (w: number, h: number) => {
    const box = area.current!.getBoundingClientRect()
    const spot = flow.screenToFlowPosition({
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    })
    const at = { x: spot.x - w / 2, y: spot.y - h / 2 }
    // One after the other, new cards would hide each other.
    while (work.now.current.cards.some((c) => Math.abs(c.x - at.x) + Math.abs(c.y - at.y) < 12)) {
      at.x += 24
      at.y += 24
    }
    return at
  }
  const add = (card: Partial<CanvasCard>, edit = false) => {
    const made = newCard(card)
    if (card.x === undefined) Object.assign(made, middle(made.w, made.h))
    // Groups lie under the cards.
    change((d) => ({
      ...d,
      cards: made.kind === 'group' ? [made, ...d.cards] : [...d.cards, made],
    }))
    select([made.id])
    if (edit) setEditing(made.id)
  }
  const addImages = async (files: File[], at?: { x: number; y: number }) => {
    for (const f of files.filter((f) => f.type.startsWith('image/'))) {
      try {
        const [stored, size] = await Promise.all([api.upload(f), measure(f)])
        const w = Math.min(320, size.width)
        const h = Math.max(40, (w * size.height) / size.width)
        const text = f.name.replace(/\.\w+$/, '')
        add({ kind: 'image', file_id: stored.id, w: Math.max(80, w), h, text, ...at })
      } catch (e) {
        onError(e as Error)
      }
    }
  }
  const remove = () => {
    if (line) return hands.unlink(line)
    if (!selected.size) return
    change((d) => ({
      cards: d.cards.filter((c) => !selected.has(c.id)),
      links: d.links.filter((k) => !selected.has(k.source) && !selected.has(k.target)),
    }))
    select([])
    focus()
  }
  const duplicate = () => {
    const ids = new Map(
      doc.cards
        .filter((c) => selected.has(c.id))
        .flatMap((c) => (c.kind === 'group' ? [c, ...within(doc.cards, c)] : [c]))
        .map((c) => [c.id, newId()]),
    )
    if (!ids.size) return
    change((d) => ({
      cards: [
        ...d.cards,
        ...d.cards
          .filter((c) => ids.has(c.id))
          .map((c) => ({ ...c, id: ids.get(c.id)!, x: c.x + 32, y: c.y + 32 })),
      ],
      links: [
        ...d.links,
        ...d.links
          .filter((k) => ids.has(k.source) && ids.has(k.target))
          .map((k) => ({
            ...k,
            id: newId(),
            source: ids.get(k.source)!,
            target: ids.get(k.target)!,
          })),
      ],
    }))
    select([...ids.values()])
  }
  const recolor = (color: CanvasCard['color']) =>
    change((d) => ({
      ...d,
      cards: d.cards.map((c) => (selected.has(c.id) ? { ...c, color } : c)),
    }))

  const hands = useMemo<Hands>(
    () => ({
      edit: setEditing,
      write: (id, text, height) =>
        change((d) => {
          const card = d.cards.find((c) => c.id === id)
          if (!card || (card.text === text && !height)) return d
          return {
            ...d,
            cards: d.cards.map((c) => (c === card ? { ...c, text, h: height ?? c.h } : c)),
          }
        }),
      startResize: () => {
        resizing.current = true
        work.mark()
      },
      // The last change of size comes right after this.
      stopResize: () => void setTimeout(() => (resizing.current = false)),
      label: (id, label) =>
        change((d) =>
          d.links.some((k) => k.id === id && k.label !== label)
            ? { ...d, links: d.links.map((k) => (k.id === id ? { ...k, label } : k)) }
            : d,
        ),
      unlink: (id) => {
        setLine(null)
        change((d) => ({ ...d, links: d.links.filter((k) => k.id !== id) }))
      },
      keep: (id) =>
        setIdeas((old) => {
          const idea = old.find((k) => k.id === id)
          if (idea) queueMicrotask(() => keepAll([idea]))
          return old.filter((k) => k.id !== id)
        }),
      dismiss: (id) => setIdeas((old) => old.filter((k) => k.id !== id)),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- these never change
    [change],
  )
  function keepAll(links: CanvasLink[]) {
    change((d) => ({
      ...d,
      links: [...d.links, ...links.filter((k) => !d.links.some((o) => o.id === k.id))],
    }))
  }

  const onNodesChange = (changes: Iterable<NodeChange<CardNode>>) => {
    const before = work.now.current
    const boxes = new Map<string, Partial<CanvasCard>>()
    let chosen: Set<string> | null = null
    let byKey = false
    for (const c of changes) {
      if (c.type === 'select') {
        chosen ??= new Set(selected)
        if (c.selected) chosen.add(c.id)
        else chosen.delete(c.id)
      } else if (c.type === 'position' && c.position) {
        if (!carried.current && !resizing.current) byKey = true
        boxes.set(c.id, { ...boxes.get(c.id), ...c.position })
      } else if (c.type === 'dimensions' && c.dimensions && resizing.current) {
        // Sizes the library measures by itself are not the user's.
        boxes.set(c.id, { ...boxes.get(c.id), w: c.dimensions.width, h: c.dimensions.height })
      }
    }
    if (chosen) {
      setSelected(chosen)
      if (chosen.size) setLine(null)
    }
    if (!boxes.size) return
    const along = new Map<string, { x: number; y: number }>()
    if (!resizing.current)
      for (const g of before.cards) {
        const to = boxes.get(g.id)
        if (g.kind !== 'group' || to?.x === undefined) continue
        const inside =
          carried.current?.get(g.id) ?? new Set(within(before.cards, g).map((c) => c.id))
        for (const id of inside)
          if (!boxes.has(id)) along.set(id, { x: to.x - g.x, y: to.y! - g.y })
      }
    const moved = before.cards.map((c) => {
      const [to, by] = [boxes.get(c.id), along.get(c.id)]
      return to ? { ...c, ...to } : by ? { ...c, x: c.x + by.x, y: c.y + by.y } : c
    })
    if (moved.every((c, n) => same(c, before.cards[n]!))) return
    if (byKey) work.mark()
    work.put({ ...before, cards: moved })
  }
  const startDrag = (nodes: { id: string }[]) => {
    work.mark()
    const { cards } = work.now.current
    const ids = new Set(nodes.map((n) => n.id))
    carried.current = new Map(
      cards
        .filter((c) => c.kind === 'group' && ids.has(c.id))
        .map((g) => [g.id, new Set(within(cards, g).map((c) => c.id))]),
    )
  }
  const stopDrag = () => {
    // The last change of place comes right after this.
    setTimeout(() => (carried.current = null))
  }

  const help = async (what: string, run: (ids: string[] | null) => Promise<void>) => {
    setBusy(what)
    try {
      await work.flush()
      const ids = doc.cards
        .filter((c) => selected.has(c.id))
        .flatMap((c) => (c.kind === 'group' ? within(doc.cards, c) : [c]))
        .map((c) => c.id)
      // One chosen card is no choice when cards are compared.
      await run(ids.length > (what === 'Finding concepts' ? 0 : 1) ? ids : null)
    } catch (e) {
      onError(e as Error)
    } finally {
      setBusy(null)
    }
  }
  const apply = (edit: (d: Doc) => Doc, said: string) => {
    const had = new Set(work.now.current.cards.map((c) => c.id))
    change(edit)
    const cards = work.now.current.cards
    const fresh = cards.filter((c) => !had.has(c.id))
    if (fresh.length) show(fresh)
    toast(said)
  }
  const toPage = (ordered: boolean) =>
    help('Making a page', async (ids) => {
      const { page_id } = await api.canvasToPage(canvas.id, ids, ordered)
      void navigate(`/pages/${page_id}`)
    })
  const hasGroups = doc.cards.some((c) => c.kind === 'group')
  const helpItems: MenuItem[] = [
    ...(model
      ? ([
          {
            label: 'Group related cards',
            icon: GroupIcon,
            onSelect: () =>
              void help('Grouping', async (ids) => {
                const groups = await api.suggestGroups(canvas.id, ids)
                apply((d) => arrangeGroups(d, groups), 'Grouped. Undo with ⌘Z.')
              }),
          },
          {
            label: 'Suggest connections',
            icon: Waypoints,
            onSelect: () =>
              void help('Looking for connections', async (ids) => {
                const found = await api.suggestConnections(canvas.id, ids)
                setIdeas(found.map((k) => newLink(k.source, k.target, k.label)))
                if (!found.length) toast('No new connections found')
              }),
          },
          {
            label: 'Find key concepts',
            icon: Tags,
            onSelect: () =>
              void help('Finding concepts', async (ids) => {
                const found = await api.findConcepts(canvas.id, ids)
                if (found.length) apply((d) => addIdeas(d, found), 'Added. Undo with ⌘Z.')
                else toast('No concepts found')
              }),
          },
          {
            label: 'Mind map of a page…',
            icon: Network,
            onSelect: () => setPicking('map'),
          },
          'separator',
        ] satisfies MenuItem[])
      : []),
    {
      label: 'Turn into a page',
      icon: FilePlus2,
      onSelect: () => void toPage(false),
    },
    ...(model && !hasGroups
      ? [
          {
            label: 'Turn into a page with headings',
            icon: FilePlus2,
            onSelect: () => void toPage(true),
          },
        ]
      : []),
  ]

  const nodes: CardNode[] = doc.cards.map((card) => {
    const page = card.page_id ? work.pages[card.page_id] : undefined
    const known = titles?.find((p) => p.id === card.page_id)
    return {
      id: card.id,
      // The library draws a border of its own around the type "group".
      type: card.kind === 'group' ? 'frame' : card.kind,
      position: { x: card.x, y: card.y },
      width: card.w,
      height: card.h,
      zIndex: card.kind === 'group' ? -1 : 0,
      selected: selected.has(card.id),
      ariaLabel: `${NAMES[card.kind]}: ${page?.title ?? (card.text || 'empty')}`,
      data: {
        card,
        page: page ?? (known && { title: known.title, icon: known.icon, text: '' }),
        editing: editing === card.id,
      },
    }
  })
  const lineOf = (link: CanvasLink, suggested: boolean): LinkEdge => ({
    id: link.id,
    type: 'line',
    source: link.source,
    target: link.target,
    selected: link.id === line,
    selectable: !suggested,
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: suggested || link.id === line ? 'var(--accent)' : 'var(--faint)',
    },
    data: { link, suggested },
  })
  const here = new Set(doc.cards.map((c) => c.id))
  const openIdeas = ideas.filter((k) => here.has(k.source) && here.has(k.target))
  const edges = [
    ...doc.links.map((k) => lineOf(k, false)),
    ...openIdeas.map((k) => lineOf(k, true)),
  ]
  const one = selected.size === 1 ? doc.cards.find((c) => selected.has(c.id)) : undefined
  const open = (card: CanvasCard) => {
    if (card.kind === 'page') void navigate(`/pages/${card.page_id}`)
    else if (card.kind !== 'image') setEditing(card.id)
  }

  return (
    <HandsContext.Provider value={hands}>
      <div className="flex min-h-11 flex-wrap items-center gap-1 border-b border-line px-3 py-1.5">
        <Button onClick={() => add({}, true)}>
          <SquarePlus size={14} /> Card
        </Button>
        <IconButton
          icon={StickyNote}
          label="Add a sticky note"
          onClick={() => add({ color: 'amber', w: 160, h: 140 }, true)}
        />
        <IconButton icon={FilePlus2} label="Add a page" onClick={() => setPicking('card')} />
        <IconButton icon={ImageIcon} label="Add an image" onClick={() => file.current?.click()} />
        <IconButton
          icon={BoxSelect}
          label={selected.size > 1 ? 'Frame the selected cards' : 'Add a group'}
          onClick={() => {
            const chosen = doc.cards.filter((c) => selected.has(c.id) && c.kind !== 'group')
            if (chosen.length < 2) return add({ kind: 'group', w: 360, h: 280 }, true)
            const { x, y, w, h } = bounds(chosen)
            add({ kind: 'group', x: x - 24, y: y - 44, w: w + 48, h: h + 68 }, true)
          }}
        />
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
          multiple
          aria-label="Image file"
          className="hidden"
          onChange={(e) => {
            void addImages([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <span className="mx-1 h-4 w-px bg-line" />
        <IconButton
          icon={Undo2}
          label="Undo"
          shortcut="⌘Z"
          disabled={!work.undo}
          className="disabled:opacity-30"
          onClick={() => work.undo?.()}
        />
        <IconButton
          icon={Redo2}
          label="Redo"
          shortcut="⇧⌘Z"
          disabled={!work.redo}
          className="disabled:opacity-30"
          onClick={() => work.redo?.()}
        />
        {selected.size > 0 && (
          <>
            <span className="mx-1 h-4 w-px bg-line" />
            <span role="group" aria-label="Colour" className="flex items-center gap-1 px-1">
              <button
                type="button"
                aria-label="No colour"
                onClick={() => recolor(null)}
                className="size-4 rounded-full border border-line bg-raised"
              />
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  data-color={c}
                  aria-label={`Colour ${c}`}
                  onClick={() => recolor(c)}
                  className="size-4 rounded-full bg-tint"
                />
              ))}
            </span>
            {one?.kind === 'page' && (
              <IconButton icon={Maximize2} label="Open the page" onClick={() => open(one)} />
            )}
            <IconButton icon={Copy} label="Duplicate" shortcut="⌘D" onClick={duplicate} />
            <IconButton
              icon={Trash2}
              label="Remove from the canvas"
              shortcut="⌫"
              onClick={remove}
            />
          </>
        )}
        <span
          role="status"
          className={cx(
            'ml-auto px-2 text-xs',
            work.state === 'error' ? 'text-warn' : 'text-faint',
          )}
        >
          {busy ? (
            <span className="flex items-center gap-1.5">
              <LoaderCircle size={13} className="animate-spin" /> {busy}…
            </span>
          ) : (
            SAVED[work.state]
          )}
        </span>
        {doc.cards.length > 0 && !busy && (
          <Menu
            align="end"
            trigger={
              <Button>
                <Sparkles size={14} /> Organise
              </Button>
            }
            items={helpItems}
          />
        )}
        {!doc.cards.length && !busy && model && (
          <Button onClick={() => setPicking('map')}>
            <Network size={14} /> Mind map of a page
          </Button>
        )}
      </div>
      {work.state === 'conflict' && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2 text-[13px]"
        >
          <span className="flex-1">This canvas was changed in another window.</span>
          <Button onClick={() => void work.settle(false).catch(onError)}>Show that version</Button>
          <Button onClick={() => void work.settle(true).catch(onError)}>Keep this one</Button>
        </div>
      )}
      <div
        ref={area}
        // Shortcuts and pasting work while the canvas has the focus.
        tabIndex={-1}
        className="relative min-h-0 flex-1 outline-none"
        onKeyDown={(e) => {
          const at = e.target as HTMLElement
          if (at.closest('input, textarea, button')) return
          const command = e.metaKey || e.ctrlKey
          const key = e.key.toLowerCase()
          if (e.key === 'Delete' || e.key === 'Backspace') remove()
          else if (command && key === 'z') (e.shiftKey ? work.redo : work.undo)?.()
          else if (command && key === 'd') duplicate()
          else if (command && key === 'a') select(doc.cards.map((c) => c.id))
          else if (e.key === 'Enter' && one && !command) open(one)
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
        onPaste={(e) => {
          if ((e.target as HTMLElement).closest('input, textarea')) return
          const files = [...e.clipboardData.files]
          const text = e.clipboardData.getData('text/plain').trim()
          if (files.length) void addImages(files)
          else if (text)
            add({ text: text.slice(0, 10_000), h: Math.min(400, 40 + 20 * lines(text)) })
          else return
          e.preventDefault()
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const at = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY })
          void addImages([...e.dataTransfer.files], at)
        }}
        onDoubleClick={(e) => {
          if (!(e.target as HTMLElement).classList.contains('react-flow__pane')) return
          const at = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY })
          add({ x: at.x - 20, y: at.y - 20 }, true)
        }}
      >
        <ReactFlow
          className="orbit-canvas"
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          onEdgeClick={(_, edge) => {
            if (openIdeas.some((k) => k.id === edge.id)) return
            setLine(edge.id)
            select([])
          }}
          onPaneClick={() => {
            setLine(null)
            focus()
          }}
          onConnect={({ source, target }) => {
            const known = doc.links.some((k) => k.source === source && k.target === target)
            if (source !== target && !known)
              change((d) => ({ ...d, links: [...d.links, newLink(source, target)] }))
          }}
          onNodeDragStart={(_, node, all) => startDrag(all.length ? all : [node])}
          onNodeDragStop={stopDrag}
          onSelectionDragStart={(_, all) => startDrag(all)}
          onSelectionDragStop={stopDrag}
          onNodeDoubleClick={(_, node) => {
            const card = doc.cards.find((c) => c.id === node.id)
            if (card) open(card)
          }}
          onMoveEnd={(_, at) => {
            try {
              localStorage.setItem(viewKey(canvas.id), JSON.stringify(at))
            } catch {
              // Only where the canvas was scrolled to; not worth a message.
            }
          }}
          {...(view ? { defaultViewport: view } : { fitView: doc.cards.length > 0 })}
          fitViewOptions={{ padding: '10%', maxZoom: 1 }}
          connectionMode={ConnectionMode.Loose}
          selectionMode={SelectionMode.Partial}
          panOnScroll
          zoomOnDoubleClick={false}
          minZoom={0.1}
          maxZoom={2.5}
          deleteKeyCode={null}
          multiSelectionKeyCode={['Meta', 'Shift', 'Control']}
          onlyRenderVisibleElements
        >
          <Background gap={24} color="var(--line)" />
          <Controls showInteractive={false} fitViewOptions={{ padding: '10%', maxZoom: 1 }} />
        </ReactFlow>
        {doc.cards.length === 0 && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] text-faint">
            Double-click anywhere to write a card
          </p>
        )}
        {openIdeas.length > 0 && (
          <div
            role="region"
            aria-label="Suggested connections"
            className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-lg bg-raised p-2 pl-3 text-[13px] shadow-pop"
          >
            {openIdeas.length} suggested connection{openIdeas.length === 1 ? '' : 's'}
            <Button
              variant="primary"
              onClick={() => {
                keepAll(openIdeas)
                setIdeas([])
              }}
            >
              Keep all
            </Button>
            <Button onClick={() => setIdeas([])}>Dismiss</Button>
          </div>
        )}
      </div>
      {picking && (
        <PagePicker
          title={picking === 'map' ? 'Mind map of a page' : 'Add a page'}
          onClose={() => setPicking(null)}
          onPick={(id) => {
            setPicking(null)
            if (picking === 'card') return add({ kind: 'page', page_id: id })
            void help('Making a mind map', async () => {
              const map = await api.mindMap(id)
              apply((d) => addMindMap(d, map, id), 'Added. Undo with ⌘Z.')
            })
          }}
        />
      )}
    </HandsContext.Provider>
  )
}

const same = (a: CanvasCard, b: CanvasCard) =>
  a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
const lines = (text: string) =>
  text.split('\n').reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length / 30)), 0)

async function measure(file: File) {
  const image = await createImageBitmap(file)
  const size = { width: image.width, height: image.height }
  image.close()
  return size
}

function PagePicker({
  title,
  onPick,
  onClose,
}: {
  title: string
  onPick: (id: string) => void
  onClose: () => void
}) {
  const { data: pages = [] } = usePages()
  const [query, setQuery] = useState('')
  const found = pages
    .filter((p) => pageTitle(p).toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 50)
  return (
    <Dialog open title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (found[0]) onPick(found[0].id)
        }}
      >
        <input
          autoFocus
          aria-label="Search pages"
          placeholder="Search pages"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={cx(inputClass, 'w-full')}
        />
      </form>
      <div className="mt-2 max-h-72 overflow-y-auto">
        {found.length === 0 && <p className="p-2 text-[13px] text-faint">No page found</p>}
        {found.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onPick(p.id)}
            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-hover"
          >
            <PageIcon name={p.icon} size={14} />
            <span className="truncate">{pageTitle(p)}</span>
          </button>
        ))}
      </div>
    </Dialog>
  )
}
