import {
  Bot,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  Files,
  Folders,
  House,
  Inbox,
  MessageCircleQuestionMark,
  PanelLeft,
  Plus,
  Search,
  Settings,
  Trash2,
  Shapes,
  Table2,
  Waypoints,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router'

import { Logo } from '@/components/Logo'
import { OrbitRing } from '@/components/OrbitRing'
import { PageIcon } from '@/components/PageIcon'
import { IconButton } from '@/components/ui'
import { useInboxCount } from '@/features/inbox/useInbox'
import { PageTree } from '@/features/pages/PageTree'
import { usePageActions, usePages } from '@/features/pages/usePages'
import { useActiveTasks, useProjects } from '@/features/tasks/useTasks'
import { isNarrow, useUi } from '@/stores/ui'
import { cx, pageTitle } from '@/utils'
import { today } from '@/utils/dates'

import { QuickCreate } from './QuickCreate'

const row =
  'flex h-7.5 w-full items-center gap-2.5 rounded-md px-2 text-[13px] transition-colors hover:bg-active/60'
const here =
  'bg-bg font-medium text-ink shadow-lift hover:bg-bg dark:bg-active dark:hover:bg-active'

const MORE = 'more-screens'
const OTHER_SCREENS = ['databases', 'canvas', 'knowledge', 'files', 'agents', 'automations']

export function Sidebar() {
  const { toggleSidebar, setPalette, expanded, setExpanded } = useUi()
  const { pathname } = useLocation()
  const { data: pages, error } = usePages()
  const { create } = usePageActions()
  const { data: projects = [] } = useProjects()
  const { data: tasks = [] } = useActiveTasks()
  const { data: unsorted = 0 } = useInboxCount()
  const favorites = pages?.filter((p) => p.is_favorite) ?? []
  const active = projects.filter((p) => p.status === 'active').slice(0, 8)
  const due = tasks.filter(
    (t) => t.status !== 'done' && !t.parent_id && t.due_date && t.due_date <= today(),
  ).length
  // Opened by hand, or because the open screen is one of them.
  const moreOpen = expanded[MORE] ?? OTHER_SCREENS.includes(pathname.split('/')[1]!)
  return (
    <aside
      aria-label="Sidebar"
      onClick={(e) => {
        if (isNarrow() && (e.target as Element).closest('a')) toggleSidebar()
      }}
      className="flex w-60 shrink-0 flex-col bg-frame max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-30 max-md:shadow-pop"
    >
      <div className="flex h-13 items-center gap-2 pr-2 pl-4">
        <Logo size={22} />
        <span className="flex-1 text-[15px] font-semibold tracking-[-0.015em]">Orbit</span>
        <IconButton icon={PanelLeft} label="Hide sidebar" shortcut="⌘\" onClick={toggleSidebar} />
        <QuickCreate />
      </div>
      <div className="px-2">
        <button
          type="button"
          className="mb-2.5 flex h-8 w-full items-center gap-2.5 rounded-md bg-bg px-2 text-[13px] text-faint shadow-lift hover:text-ink"
          onClick={() => setPalette(true)}
        >
          <Search size={15} strokeWidth={1.8} />
          <span className="flex-1 text-left">Search</span>
          <kbd className="font-sans text-xs">⌘K</kbd>
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <NavRow to="/" icon={House} label="Home" />
        <NavRow to="/inbox" icon={Inbox} label="Inbox" count={unsorted} countLabel="to sort" />
        <NavRow to="/ask" icon={MessageCircleQuestionMark} label="Ask" within />
        <NavRow to="/tasks" icon={CircleCheck} label="Tasks" count={due} countLabel="due" />
        <NavRow to="/projects" icon={Folders} label="Projects" />
        <NavRow to="/calendar" icon={CalendarDays} label="Calendar" />
        <button
          type="button"
          aria-expanded={moreOpen}
          className={cx(row, 'mb-4 w-full text-soft')}
          onClick={() => setExpanded(MORE, !moreOpen)}
        >
          <ChevronRight
            size={16}
            strokeWidth={1.8}
            className={cx('transition-transform', moreOpen && 'rotate-90')}
          />
          More
        </button>
        {moreOpen && (
          <div className="-mt-4 mb-4">
            <NavRow to="/databases" icon={Table2} label="Databases" within />
            <NavRow to="/canvas" icon={Shapes} label="Canvas" within />
            <NavRow to="/knowledge" icon={Waypoints} label="Knowledge" />
            <NavRow to="/files" icon={Files} label="Files" />
            <NavRow to="/agents" icon={Bot} label="Agents" within />
            <NavRow to="/automations" icon={Zap} label="Automations" />
          </div>
        )}
        {favorites.length > 0 && (
          <Group title="Favourites">
            {favorites.map((p) => (
              <NavLink
                key={p.id}
                to={`/pages/${p.id}`}
                className={({ isActive }) => cx(row, isActive && here)}
              >
                <PageIcon name={p.icon} />
                <span className="truncate">{pageTitle(p)}</span>
              </NavLink>
            ))}
          </Group>
        )}
        <Group
          title="Pages"
          action={
            <IconButton
              icon={Plus}
              label="New page"
              shortcut="⌘J"
              className="size-6"
              onClick={() => create.mutate(null)}
            />
          }
        >
          {error && <p className="px-2 py-1 text-[13px] text-danger">{error.message}</p>}
          {pages?.length === 0 && (
            <button
              type="button"
              className={cx(row, 'text-faint')}
              onClick={() => create.mutate(null)}
            >
              <Plus size={14} /> Create your first page
            </button>
          )}
          {pages && <PageTree pages={pages} />}
        </Group>
        {active.length > 0 && (
          <Group title="Active projects">
            {active.map((p) => (
              <NavLink
                key={p.id}
                to={`/projects/${p.id}`}
                className={({ isActive }) => cx(row, isActive && here)}
              >
                <OrbitRing value={p.progress} color={p.color} size={17} />
                <span className="truncate">{p.name}</span>
              </NavLink>
            ))}
          </Group>
        )}
      </div>
      <div className="p-2">
        <NavRow to="/trash" icon={Trash2} label="Trash" />
        <NavRow to="/settings" icon={Settings} label="Settings" />
      </div>
    </aside>
  )
}

function Group({
  title,
  action,
  children,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="mb-4">
      <div className="flex h-7 items-center pr-1 pl-2">
        <h2 className="flex-1 text-xs font-medium text-faint">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function NavRow({
  to,
  icon: Icon,
  label,
  count = 0,
  countLabel,
  within,
}: {
  to: string
  icon: LucideIcon
  label: string
  count?: number
  countLabel?: string
  /** Stay marked on the addresses below this one. */
  within?: boolean
}) {
  return (
    <NavLink
      to={to}
      end={!within}
      className={({ isActive }) => cx(row, isActive ? here : 'text-soft')}
    >
      <Icon size={16} strokeWidth={1.8} />
      <span className="flex-1">{label}</span>
      {count > 0 && (
        <span className="text-xs text-faint tabular-nums" title={`${count} ${countLabel}`}>
          {count}
        </span>
      )}
    </NavLink>
  )
}
