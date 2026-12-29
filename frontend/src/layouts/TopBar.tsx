import { ChevronRight, PanelLeft } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router'

import { IconButton } from '@/components/ui'
import { useUi } from '@/stores/ui'

type Props = { crumbs?: { label: string; to: string }[]; current?: string; actions?: ReactNode }

export function TopBar({ crumbs = [], current, actions }: Props) {
  const { sidebarOpen, toggleSidebar } = useUi()
  return (
    <header className="flex h-11 shrink-0 items-center gap-1 px-3">
      {!sidebarOpen && (
        <IconButton icon={PanelLeft} label="Show sidebar" shortcut="⌘\" onClick={toggleSidebar} />
      )}
      <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center text-[13px]">
        {crumbs.map((crumb) => (
          <Fragment key={crumb.to}>
            <Link
              to={crumb.to}
              className="max-w-40 truncate rounded px-1.5 py-0.5 text-faint hover:bg-hover hover:text-ink"
            >
              {crumb.label}
            </Link>
            <ChevronRight size={12} className="shrink-0 text-faint" />
          </Fragment>
        ))}
        <span aria-current="page" className="truncate px-1.5 text-soft">
          {current}
        </span>
      </nav>
      {actions}
    </header>
  )
}
