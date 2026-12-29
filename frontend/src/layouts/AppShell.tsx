import { Tooltip } from 'radix-ui'
import { useEffect } from 'react'
import { Outlet } from 'react-router'

import { Toasts } from '@/components/Toasts'
import { CommandPalette } from '@/features/palette/CommandPalette'
import { usePageActions } from '@/features/pages/usePages'
import { TaskPanel } from '@/features/tasks/TaskPanel'
import { useApplyTheme } from '@/features/settings/usePreferences'
import { useUi } from '@/stores/ui'
import { cx } from '@/utils'

import { Sidebar } from './Sidebar'

export function AppShell() {
  const { sidebarOpen, toggleSidebar, setPalette } = useUi()
  const { create } = usePageActions()
  useApplyTheme()

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      const actions: Record<string, () => void> = {
        k: () => setPalette(!useUi.getState().paletteOpen),
        '\\': toggleSidebar,
        j: () => create.mutate(null),
      }
      const action = actions[event.key.toLowerCase()]
      if (!action) return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) action()
    }
    // Capture phase: the editor binds some of these too, and Orbit's meaning wins.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [create, setPalette, toggleSidebar])

  return (
    <Tooltip.Provider delayDuration={500}>
      <a
        href="#content"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('content')?.focus()
        }}
        className="fixed top-2 left-2 z-50 -translate-y-20 rounded-md bg-raised px-3 py-1.5 text-[13px] font-medium shadow-pop focus:translate-y-0"
      >
        Skip to content
      </a>
      <div className="flex h-full">
        {sidebarOpen && <Sidebar />}
        <div
          className={cx(
            'my-2 mr-2 flex min-w-0 flex-1 overflow-hidden rounded-[10px] bg-bg shadow-lift',
            !sidebarOpen && 'ml-2',
          )}
        >
          <main id="content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">
            <Outlet />
          </main>
          <TaskPanel />
        </div>
      </div>
      <CommandPalette />
      <Toasts />
    </Tooltip.Provider>
  )
}
