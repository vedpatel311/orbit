import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Command } from 'cmdk'
import {
  FilePlus2,
  House,
  Moon,
  PanelLeft,
  Settings,
  Sun,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'

import { PageIcon } from '@/components/PageIcon'
import { Marked } from '@/components/ui'
import { usePageActions, usePages } from '@/features/pages/usePages'
import { useDark, useUpdatePreferences } from '@/features/settings/usePreferences'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import { pageTitle, timeAgo } from '@/utils'

type Action = { label: string; words?: string; icon: LucideIcon; keys?: string; run: () => void }

export function CommandPalette() {
  const { paletteOpen, setPalette } = useUi()
  return (
    <Dialog.Root open={paletteOpen} onOpenChange={setPalette}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/25 dark:bg-black/55" />
        <Dialog.Content
          aria-describedby={undefined}
          className="animate-pop fixed top-[14vh] left-1/2 z-50 w-[calc(100vw-32px)] max-w-[600px] -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-raised shadow-pop outline-none"
        >
          <Dialog.Title className="sr-only">Search and commands</Dialog.Title>
          <Palette close={() => setPalette(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function useDebounced(value: string, delay: number) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}

function Palette({ close }: { close: () => void }) {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const text = query.trim()
  const settled = useDebounced(text, 80)
  const { data: pages = [] } = usePages()
  const { create } = usePageActions()
  const preferences = useUpdatePreferences()
  const toggleSidebar = useUi((s) => s.toggleSidebar)
  const dark = useDark()
  const results = useQuery({
    queryKey: ['search', settled],
    queryFn: ({ signal }) => api.search(settled, signal),
    enabled: !!settled,
    placeholderData: keepPreviousData,
    staleTime: 0,
  })

  const actions: Action[] = [
    {
      label: 'New page',
      words: 'create add',
      icon: FilePlus2,
      keys: '⌘J',
      run: () => create.mutate(null),
    },
    { label: 'Go to Home', icon: House, run: () => navigate('/') },
    {
      label: 'Open settings',
      words: 'preferences backup',
      icon: Settings,
      run: () => navigate('/settings'),
    },
    { label: 'Open trash', words: 'deleted restore', icon: Trash2, run: () => navigate('/trash') },
    {
      label: dark ? 'Switch to light theme' : 'Switch to dark theme',
      words: 'toggle appearance mode',
      icon: dark ? Sun : Moon,
      run: () => preferences.mutate({ theme: dark ? 'light' : 'dark' }),
    },
    { label: 'Toggle sidebar', icon: PanelLeft, keys: '⌘\\', run: toggleSidebar },
  ]
  const shown = actions.filter((a) =>
    `${a.label} ${a.words ?? ''}`.toLowerCase().includes(text.toLowerCase()),
  )
  const recent = pages
    .filter((p) => p.last_opened_at)
    .sort((a, b) => b.last_opened_at!.localeCompare(a.last_opened_at!))
    .slice(0, 5)
  const hits = text ? (results.data ?? []) : []

  // Results arrive after typing, so the top one is highlighted whenever the list changes.
  const first = hits[0]?.entity_id ?? (text ? undefined : recent[0]?.id) ?? shown[0]?.label ?? ''
  const listKey = `${text}\n${first}`
  const [choice, setChoice] = useState({ listKey: '', value: '' })
  const selected = choice.listKey === listKey ? choice.value : first

  const pick = (run: () => void) => () => {
    close()
    run()
  }
  const item =
    'flex min-h-9 items-center gap-3 rounded-md px-3 py-1.5 text-[13.5px] data-[selected=true]:bg-hover'
  const group =
    '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-faint'

  return (
    <Command
      shouldFilter={false}
      loop
      label="Search and commands"
      value={selected}
      onValueChange={(value) => setChoice({ listKey, value })}
    >
      <Command.Input
        autoFocus
        value={query}
        onValueChange={setQuery}
        placeholder="Search pages or run a command"
        className="h-12 w-full border-b border-line bg-transparent px-5 text-[15px] outline-none placeholder:text-faint"
      />
      <Command.List className="max-h-[52vh] overflow-y-auto p-2">
        {text && !results.isFetching && settled === text && (
          <Command.Empty className="px-3 py-6 text-center text-[13px] text-faint">
            {results.error ? results.error.message : `Nothing matches “${text}”`}
          </Command.Empty>
        )}
        {hits.length > 0 && (
          <Command.Group heading="Pages" className={group}>
            {hits.map((hit) => (
              <Command.Item
                key={hit.entity_id}
                value={hit.entity_id}
                onSelect={pick(() => navigate(`/pages/${hit.entity_id}`))}
                className={item}
              >
                <PageIcon name={pages.find((p) => p.id === hit.entity_id)?.icon ?? null} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    {hit.title ? <Marked text={hit.title_marked} /> : 'Untitled'}
                  </span>
                  {hit.snippet.trim() && (
                    <span className="block truncate text-xs text-faint">
                      <Marked text={hit.snippet} />
                    </span>
                  )}
                </span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {!text && recent.length > 0 && (
          <Command.Group heading="Recent" className={group}>
            {recent.map((p) => (
              <Command.Item
                key={p.id}
                value={p.id}
                onSelect={pick(() => navigate(`/pages/${p.id}`))}
                className={item}
              >
                <PageIcon name={p.icon} />
                <span className="flex-1 truncate">{pageTitle(p)}</span>
                <span className="text-xs text-faint">{timeAgo(p.last_opened_at!)}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {shown.length > 0 && (
          <Command.Group heading="Commands" className={group}>
            {shown.map((a) => (
              <Command.Item key={a.label} value={a.label} onSelect={pick(a.run)} className={item}>
                <a.icon size={15} strokeWidth={1.8} className="text-faint" />
                <span className="flex-1">{a.label}</span>
                {a.keys && <kbd className="font-sans text-xs text-faint">{a.keys}</kbd>}
              </Command.Item>
            ))}
          </Command.Group>
        )}
      </Command.List>
    </Command>
  )
}
