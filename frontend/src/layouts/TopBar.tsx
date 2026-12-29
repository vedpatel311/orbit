import { ChevronRight, PanelLeft } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router'

import { IconButton } from '@/components/ui'
import { useUi } from '@/stores/ui'

type Props = {
  crumbs?: { label: string; to: string }[]
  current?: string
  /**
   * For screens without a heading of their own: `current` becomes it. Where the title is a field,
   * it is `hidden` and only read out.
   */
  heading?: boolean | 'hidden'
  /** View switcher and similar, beside the title. */
  children?: ReactNode
  actions?: ReactNode
}

export function TopBar({ crumbs = [], current, heading, children, actions }: Props) {
  const { sidebarOpen, toggleSidebar } = useUi()
  return (
    <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-1 border-b border-line px-3 py-1.5">
      {!sidebarOpen && (
        <IconButton icon={PanelLeft} label="Show sidebar" shortcut="⌘\" onClick={toggleSidebar} />
      )}
      {heading === 'hidden' && <h1 className="sr-only">{current}</h1>}
      {heading === true ? (
        <h1 className="mr-3 pl-2 text-[15px] font-semibold tracking-[-0.01em]">{current}</h1>
      ) : (
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center text-[13px]">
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
      )}
      {children}
      <span className="flex-1" />
      {actions}
    </header>
  )
}
