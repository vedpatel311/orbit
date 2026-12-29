import { useQueryClient } from '@tanstack/react-query'
import {
  FileText,
  Image,
  Inbox,
  Link2,
  LoaderCircle,
  Table2,
  Text,
  Trash2,
  Undo2,
} from 'lucide-react'
import { useState } from 'react'

import { Tabs } from '@/components/fields'
import { Empty, IconButton, Problem } from '@/components/ui'
import { useOpenEntity } from '@/features/palette/useOpenEntity'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { InboxItem } from '@/types'
import { cx, timeAgo } from '@/utils'

import { Capture } from './Capture'
import { Review } from './Review'
import { useInbox, useInboxActions } from './useInbox'

export function InboxPage() {
  const [view, setView] = useState<'open' | 'done'>('open')
  const [dragging, setDragging] = useState(false)
  // Until the user picks one, the first item is open. '' means all are closed.
  const [picked, setPicked] = useState<string | null>(null)
  const list = useInbox(view === 'done')
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)

  const add = async (work: () => Promise<unknown>) => {
    try {
      await work()
      setView('open')
      return true
    } catch (e) {
      toast((e as Error).message, { tone: 'error' })
      return false
    } finally {
      void client.invalidateQueries({ queryKey: ['inbox'] })
    }
  }
  const addFiles = async (files: File[]) => {
    for (const file of files) await add(() => api.addFileToInbox(file))
  }
  const items = list.data ?? []
  const open = items.some((i) => i.id === picked) || picked === '' ? picked : items[0]?.id

  return (
    <>
      <TopBar current="Inbox" heading />
      <div
        className="relative flex-1 overflow-y-auto"
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setDragging(false)
          void addFiles([...e.dataTransfer.files])
        }}
      >
        <div
          className={cx(
            'mx-auto max-w-3xl px-8 py-7 max-sm:px-4',
            dragging && 'rounded-xl outline-2 -outline-offset-8 outline-accent outline-dashed',
          )}
        >
          <Capture onText={(text) => add(() => api.addToInbox(text))} onFiles={addFiles} />
          <div className="mt-6 mb-3">
            <Tabs
              label="Show"
              value={view}
              options={{ open: 'To sort', done: 'Done' }}
              onChange={setView}
            />
          </div>
          {list.error && <Problem error={list.error} retry={() => void list.refetch()} />}
          {list.data && !items.length && (
            <Empty title={view === 'open' ? 'Nothing to sort' : 'Nothing here yet'} icon={Inbox}>
              {view === 'open'
                ? 'Drop things in as they come. Orbit suggests where they belong, and you decide.'
                : 'What you file or archive is listed here, where you can undo it.'}
            </Empty>
          )}
          <ul className="space-y-2">
            {items.map((item) =>
              view === 'done' ? (
                <Done key={item.id} item={item} />
              ) : (
                <ToSort
                  key={item.id}
                  item={item}
                  open={item.id === open}
                  toggle={() => setPicked(item.id === open ? '' : item.id)}
                />
              ),
            )}
          </ul>
        </div>
      </div>
    </>
  )
}

function KindIcon({ item: { kind, file } }: { item: InboxItem }) {
  const props = { size: 16, strokeWidth: 1.8, className: 'shrink-0 text-faint' }
  if (kind === 'link') return <Link2 {...props} />
  if (kind === 'text') return <Text {...props} />
  if (file?.mime.startsWith('image/')) return <Image {...props} />
  return file?.mime === 'text/csv' ? <Table2 {...props} /> : <FileText {...props} />
}

function ToSort({ item, open, toggle }: { item: InboxItem; open: boolean; toggle: () => void }) {
  const waiting = item.status === 'waiting'
  return (
    <li className="rounded-lg bg-raised shadow-lift">
      <button
        type="button"
        aria-expanded={open && !waiting}
        disabled={waiting}
        onClick={toggle}
        className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left"
      >
        <KindIcon item={item} />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
          {item.suggestion?.title || item.title}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-faint">
          {waiting && <LoaderCircle size={13} className="animate-spin motion-reduce:hidden" />}
          {waiting ? 'Reading…' : timeAgo(item.created_at)}
        </span>
      </button>
      {open && !waiting && <Review item={item} />}
    </li>
  )
}

function Done({ item }: { item: InboxItem }) {
  const openEntity = useOpenEntity()
  const { change, remove } = useInboxActions()
  return (
    <li className="flex items-center gap-3 border-b border-line px-1 py-2.5 text-[13px]">
      <KindIcon item={item} />
      <div className="min-w-0 flex-1">
        <p className="truncate">{item.title}</p>
        <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-faint">
          {item.status === 'archived' && 'Archived'}
          {item.filed_as.map((made) => (
            <button
              key={made.id}
              type="button"
              className="underline underline-offset-2 hover:text-ink"
              onClick={() => void openEntity(made.kind, made.id)}
            >
              {made.kind === 'page' ? 'Page' : 'Task'}: {made.title}
            </button>
          ))}
        </p>
      </div>
      <IconButton
        icon={Undo2}
        label="Move back to the inbox"
        onClick={() => change.mutate({ id: item.id, action: 'undo' })}
      />
      <IconButton
        icon={Trash2}
        label="Remove from this list"
        onClick={() => remove.mutate(item.id)}
      />
    </li>
  )
}
