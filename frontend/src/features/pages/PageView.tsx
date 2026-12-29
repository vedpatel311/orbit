import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bot,
  Braces,
  Ellipsis,
  FileDown,
  History,
  ImagePlus,
  ListTodo,
  RefreshCw,
  SmilePlus,
  Star,
  X,
} from 'lucide-react'
import { Popover } from 'radix-ui'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'

import { PAGE_ICONS, PageIcon } from '@/components/PageIcon'
import { Button, IconButton, Problem } from '@/components/ui'
import { useDark, usePreferences } from '@/features/settings/usePreferences'
import { TopBar } from '@/layouts/TopBar'
import { api, ApiError, fileUrl } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { BlockJson, Page, PageSummary } from '@/types'
import { cx, pageTitle, timeAgo } from '@/utils'

import { PageAgentDialog } from '@/features/agents/PageAgentDialog'
import { TaskIdeas } from '@/features/tasks/TaskIdeas'
import { useAiStatus } from '@/features/assistant/useAi'
import { PageConnections, PageTags } from './Connections'
import { HistoryDialog } from './PageDialogs'
import { LivingBar, LivingDialog } from './LivingBar'
import { PageMenu } from './PageTree'
import { clearDraft, closingSaves, PageSaver, recoverDraft, type SaveStatus } from './saver'
import { pathTo } from './tree'
import { liveEditors, usePageActions, usePages } from './usePages'

const Editor = lazy(() => import('./Editor'))

export function PageView() {
  const { pageId = '' } = useParams()
  const page = useQuery({
    queryKey: ['page', pageId],
    queryFn: async () => {
      await closingSaves.get(pageId) // Never load a page from before its own last save.
      return api.page(pageId)
    },
    // The open editor is the source of truth, so nothing refetches underneath it.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnMount: 'always',
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  })
  if (page.error) {
    return (
      <>
        <TopBar />
        <Problem error={page.error} retry={() => page.refetch()} />
      </>
    )
  }
  if (!page.data || page.isFetching) return <TopBar />
  return <LoadedPage key={`${page.data.id}:${page.dataUpdatedAt}`} page={page.data} />
}

function LoadedPage({ page: loaded }: { page: Page }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const isNew = !!useLocation().state?.isNew
  const { toast } = useUi()
  const { data: pages = [] } = usePages()
  const { favorite, refresh } = usePageActions()
  const { data: preferences } = usePreferences()
  const dark = useDark()

  // Decided once per load: does unsaved work from last time belong on top of this page?
  const [recovery] = useState(() => recoverDraft(loaded))
  const start = recovery.kind === 'apply' ? { ...loaded, ...recovery.edit } : loaded

  const [title, setTitle] = useState(start.title)
  const [status, setStatus] = useState<SaveStatus>('saved')
  const [savedAt, setSavedAt] = useState(loaded.updated_at)
  const [cover, setCover] = useState(loaded.cover_file_id)
  const [showHistory, setShowHistory] = useState(false)
  const [giveAway, setGiveAway] = useState(false)
  const [keepFresh, setKeepFresh] = useState(false)
  const [findTasks, setFindTasks] = useState(false)
  const model = useAiStatus().data?.settings.enabled ?? false
  const saver = useRef<PageSaver | null>(null)
  const focusEditor = useRef<(() => void) | null>(null)
  // Enter in the title can come before the editor has loaded; it then takes focus once it has.
  const focusWhenReady = useRef(false)
  const summary = pages.find((p) => p.id === loaded.id) ?? loaded

  const patchTree = useCallback(
    (change: Partial<PageSummary>) =>
      client.setQueryData<PageSummary[]>(['pages'], (old) =>
        old?.map((p) => (p.id === loaded.id ? { ...p, ...change } : p)),
      ),
    [client, loaded.id],
  )

  useEffect(() => {
    const current = new PageSaver(loaded.id, loaded.version, api.savePage, setStatus, (saved) => {
      setSavedAt(saved.updated_at)
      patchTree({ title: saved.title, updated_at: saved.updated_at })
    })
    saver.current = current
    if (recovery.kind === 'apply') {
      current.edit(recovery.edit)
      toast('Restored edits that hadn’t been saved last time')
    } else if (recovery.kind === 'diverged') {
      const { title: draftTitle, content } = recovery.edit
      api
        .createPage({
          title: `${draftTitle ?? loaded.title ?? 'Untitled'} (recovered edits)`,
          parent_id: loaded.parent_id,
          content: content ?? loaded.content,
        })
        .then((copy) => {
          clearDraft(loaded.id)
          refresh()
          toast('Unsaved edits from another session were kept as a separate page', {
            action: { label: 'Open', run: () => navigate(`/pages/${copy.id}`) },
          })
        })
        .catch(() => {}) // The draft stays and is offered again next time.
    }
    api.opened(loaded.id).then(refresh, () => {})
    liveEditors.set(loaded.id, {
      setTitle: (next) => {
        setTitle(next)
        current.edit({ title: next })
      },
    })
    const onExit = () => current.persistOnExit()
    window.addEventListener('pagehide', onExit)
    return () => {
      window.removeEventListener('pagehide', onExit)
      liveEditors.delete(loaded.id)
      const closing = current.flush().finally(() => {
        current.close()
        closingSaves.delete(loaded.id)
      })
      closingSaves.set(loaded.id, closing)
    }
    // Runs once per loaded page: the component is remounted when another one loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const reload = () => client.resetQueries({ queryKey: ['page', loaded.id] })
  const setFocus = useCallback((focus: () => void) => {
    focusEditor.current = focus
    if (focusWhenReady.current) focus()
    focusWhenReady.current = false
  }, [])
  const setIcon = (icon: string | null) => {
    patchTree({ icon })
    api.updatePage(loaded.id, { icon }).catch((e: Error) => toast(e.message, { tone: 'error' }))
  }
  const changeCover = async (file: File | null) => {
    try {
      const id = file ? (await api.upload(file)).id : null
      await api.updatePage(loaded.id, { cover_file_id: id })
      setCover(id)
    } catch (error) {
      toast((error as Error).message, { tone: 'error' })
    }
  }
  const exportAs = async (format: 'markdown' | 'json') => {
    await saver.current?.flush()
    const link = document.createElement('a')
    link.href = `/api/v1/pages/${loaded.id}/export/${format}`
    link.download = ''
    link.click()
  }

  const column = cx(
    'mx-auto w-full',
    preferences?.editor_width === 'wide' ? 'max-w-[1080px]' : 'max-w-[800px]',
  )

  return (
    <>
      <TopBar
        heading="hidden"
        crumbs={pathTo(pages, loaded.id)
          .slice(0, -1)
          .map((p) => ({ label: pageTitle(p), to: `/pages/${p.id}` }))}
        current={title || 'Untitled'}
        actions={
          <>
            <SaveBadge status={status} savedAt={savedAt} />
            <IconButton
              icon={Star}
              label={summary.is_favorite ? 'Remove from favourites' : 'Add to favourites'}
              active={summary.is_favorite}
              onClick={() => favorite.mutate(summary)}
            />
            <PageMenu
              page={{ ...summary, title }}
              align="end"
              trigger={<IconButton icon={Ellipsis} label="Page actions" tip={false} />}
              extra={[
                ...(model
                  ? [
                      {
                        label: 'Find tasks with AI',
                        icon: ListTodo,
                        onSelect: () => void saver.current?.flush().then(() => setFindTasks(true)),
                      },
                      {
                        label: 'Give to an agent',
                        icon: Bot,
                        onSelect: () => void saver.current?.flush().then(() => setGiveAway(true)),
                      },
                      {
                        label: 'Keep up to date',
                        icon: RefreshCw,
                        onSelect: () => void saver.current?.flush().then(() => setKeepFresh(true)),
                      },
                    ]
                  : []),
                {
                  label: 'Version history',
                  icon: History,
                  onSelect: () => void saver.current?.flush().then(() => setShowHistory(true)),
                },
                {
                  label: 'Export as Markdown',
                  icon: FileDown,
                  onSelect: () => void exportAs('markdown'),
                },
                { label: 'Export as JSON', icon: Braces, onSelect: () => void exportAs('json') },
              ]}
            />
          </>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {status === 'conflict' && (
          <ConflictBar
            onKeepMine={async () => {
              const latest = await api.page(loaded.id)
              await saver.current?.overwrite(latest.version)
            }}
            onLoadLatest={() => {
              saver.current?.discard()
              void reload()
            }}
          />
        )}
        {cover && (
          <div className="group relative h-48">
            <img src={fileUrl(cover)} alt="" className="size-full object-cover" />
            <Button
              className="absolute right-4 bottom-3 opacity-0 group-hover:opacity-100 focus:opacity-100"
              onClick={() => void changeCover(null)}
            >
              <X size={14} /> Remove cover
            </Button>
          </div>
        )}
        <div className={cx(column, 'group/head px-[54px] pt-14')}>
          <div className="mb-2 flex h-8 items-center gap-1">
            {summary.icon && (
              <IconPicker value={summary.icon} onPick={setIcon}>
                <button
                  type="button"
                  aria-label="Change icon"
                  className="-ml-1.5 rounded-md p-1.5 hover:bg-hover"
                >
                  <PageIcon name={summary.icon} size={26} />
                </button>
              </IconPicker>
            )}
            <div className="flex gap-1 text-faint opacity-0 transition-opacity group-focus-within/head:opacity-100 group-hover/head:opacity-100">
              {!summary.icon && (
                <IconPicker value={null} onPick={setIcon}>
                  <button type="button" className={cx(headButton, '-ml-2')}>
                    <SmilePlus size={14} /> Add icon
                  </button>
                </IconPicker>
              )}
              {!cover && (
                <label className={cx(headButton, 'focus-within:outline-2')}>
                  <ImagePlus size={14} /> Add cover
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) void changeCover(file)
                    }}
                  />
                </label>
              )}
            </div>
          </div>
          <textarea
            aria-label="Page title"
            rows={1}
            autoFocus={isNew}
            onBlur={() => (focusWhenReady.current = false)}
            maxLength={500}
            placeholder="Untitled"
            value={title}
            onChange={(e) => {
              const next = e.target.value.replace(/\n/g, ' ')
              setTitle(next)
              saver.current?.edit({ title: next })
            }}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' && !e.nativeEvent.isComposing) || e.key === 'ArrowDown') {
                e.preventDefault()
                if (focusEditor.current) focusEditor.current()
                else focusWhenReady.current = true
              }
            }}
            className="field-sizing-content w-full resize-none bg-transparent text-[32px] leading-tight font-bold tracking-[-0.025em] outline-none placeholder:text-faint/50"
          />
          <PageTags pageId={loaded.id} />
          <LivingBar
            pageId={loaded.id}
            beforeChange={async () => saver.current?.flush()}
            onVersion={(version) => {
              if (saver.current?.canTakeOver(version)) void reload()
            }}
            onEdit={() => setKeepFresh(true)}
          />
        </div>
        <div className={cx(column, 'orbit-editor pt-3 pb-10')}>
          <Suspense fallback={<p className="px-[54px] text-faint">Opening editor…</p>}>
            <Editor
              pageId={loaded.id}
              content={start.content}
              dark={dark}
              onReady={setFocus}
              onChange={(content: BlockJson[]) => saver.current?.edit({ content })}
            />
          </Suspense>
        </div>
        <PageConnections pageId={loaded.id} className={cx(column, 'px-[54px]')} />
      </div>
      {keepFresh && <LivingDialog pageId={loaded.id} onClose={() => setKeepFresh(false)} />}
      {giveAway && <PageAgentDialog page={loaded.id} onClose={() => setGiveAway(false)} />}
      {findTasks && <TaskIdeas pageId={loaded.id} onClose={() => setFindTasks(false)} />}
      {showHistory && (
        <HistoryDialog
          pageId={loaded.id}
          onClose={() => setShowHistory(false)}
          onRestored={() => {
            saver.current?.discard()
            setShowHistory(false)
            refresh()
            void reload()
            toast('Version restored')
          }}
        />
      )}
    </>
  )
}

const headButton = 'flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] hover:bg-hover'

const STATUS: Record<SaveStatus, string> = {
  saved: 'Saved',
  unsaved: 'Editing',
  saving: 'Saving…',
  offline: 'Not saved. Retrying',
  conflict: 'Not saved. Changed elsewhere',
  error: 'Not saved. This text was refused',
}

function SaveBadge({ status, savedAt }: { status: SaveStatus; savedAt: string }) {
  const bad = status === 'offline' || status === 'conflict' || status === 'error'
  return (
    <span
      role="status"
      aria-label="Save status"
      title={`Last saved ${timeAgo(savedAt)}`}
      className={cx('mr-2 text-xs', bad ? 'font-medium text-danger' : 'text-faint')}
    >
      {STATUS[status]}
    </span>
  )
}

function ConflictBar({
  onKeepMine,
  onLoadLatest,
}: {
  onKeepMine: () => Promise<void>
  onLoadLatest: () => void
}) {
  const toast = useUi((s) => s.toast)
  return (
    <div
      role="alert"
      className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-line bg-raised px-5 py-2.5 text-[13px]"
    >
      <p className="flex-1">
        This page was changed in another window. If you keep your text, the other version stays in
        the history.
      </p>
      <Button onClick={onLoadLatest}>Use the other version</Button>
      <Button
        variant="primary"
        onClick={() => onKeepMine().catch((e: Error) => toast(e.message, { tone: 'error' }))}
      >
        Keep my text
      </Button>
    </div>
  )
}

function IconPicker({
  value,
  onPick,
  children,
}: {
  value: string | null
  onPick: (icon: string | null) => void
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const pick = (icon: string | null) => {
    onPick(icon)
    setOpen(false)
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          className="animate-pop z-50 w-72 rounded-lg border border-line bg-raised p-2 shadow-pop"
        >
          <div className="grid grid-cols-8">
            {Object.keys(PAGE_ICONS).map((name) => (
              <button
                key={name}
                type="button"
                aria-label={name}
                aria-pressed={value === name}
                onClick={() => pick(name)}
                className={cx(
                  'flex size-8 items-center justify-center rounded-md hover:bg-hover',
                  value === name && 'bg-active',
                )}
              >
                <PageIcon name={name} size={17} />
              </button>
            ))}
          </div>
          {value && (
            <button
              type="button"
              className="mt-1 h-7 w-full rounded-md text-[13px] text-faint hover:bg-hover"
              onClick={() => pick(null)}
            >
              Remove icon
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
