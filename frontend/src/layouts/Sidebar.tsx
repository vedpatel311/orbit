import {
  CalendarDays,
  CircleCheck,
  Folders,
  House,
  PanelLeft,
  Plus,
  Search,
  Settings,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router'

import { Logo } from '@/components/Logo'
import { PageIcon } from '@/components/PageIcon'
import { IconButton } from '@/components/ui'
import { PageTree } from '@/features/pages/PageTree'
import { usePageActions, usePages } from '@/features/pages/usePages'
import { useUi } from '@/stores/ui'
import { cx, pageTitle } from '@/utils'

const row = 'flex h-7 w-full items-center gap-2.5 rounded-md px-2 text-[13px] hover:bg-hover'

export function Sidebar() {
  const { toggleSidebar, setPalette } = useUi()
  const { data: pages, error } = usePages()
  const { create } = usePageActions()
  const favorites = pages?.filter((p) => p.is_favorite) ?? []
  return (
    <aside
      aria-label="Sidebar"
      className="flex w-62 shrink-0 flex-col border-r border-line bg-side max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-30 max-md:shadow-pop"
    >
      <div className="flex h-11 items-center gap-2 pr-2 pl-4">
        <Logo />
        <span className="flex-1 font-semibold tracking-tight">Orbit</span>
        <IconButton icon={PanelLeft} label="Hide sidebar" shortcut="⌘\" onClick={toggleSidebar} />
      </div>
      <div className="px-2">
        <button type="button" className={cx(row, 'text-soft')} onClick={() => setPalette(true)}>
          <Search size={15} strokeWidth={1.8} />
          <span className="flex-1 text-left">Search</span>
          <kbd className="font-sans text-xs text-faint">⌘K</kbd>
        </button>
        <NavRow to="/" icon={House} label="Home" />
        <NavRow to="/tasks" icon={CircleCheck} label="Tasks" />
        <NavRow to="/projects" icon={Folders} label="Projects" within />
        <NavRow to="/calendar" icon={CalendarDays} label="Calendar" />
      </div>
      <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {favorites.length > 0 && (
          <Group title="Favourites">
            {favorites.map((p) => (
              <NavLink
                key={p.id}
                to={`/pages/${p.id}`}
                className={({ isActive }) => cx(row, isActive && 'bg-active')}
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
      </div>
      <div className="border-t border-line p-2">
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
  within = false,
}: {
  to: string
  icon: LucideIcon
  label: string
  /** Stay highlighted on the pages below this one. */
  within?: boolean
}) {
  return (
    <NavLink
      to={to}
      end={!within}
      className={({ isActive }) => cx(row, isActive ? 'bg-active font-medium' : 'text-soft')}
    >
      <Icon size={15} strokeWidth={1.8} /> {label}
    </NavLink>
  )
}
