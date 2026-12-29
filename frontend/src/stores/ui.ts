import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Toast = {
  id: number
  text: string
  tone: 'info' | 'error'
  action?: { label: string; run: () => void }
}

type UiState = {
  sidebarOpen: boolean
  expanded: Record<string, boolean>
  paletteOpen: boolean
  toasts: Toast[]
  toggleSidebar: () => void
  setExpanded: (id: string, open: boolean) => void
  setPalette: (open: boolean) => void
  toast: (text: string, options?: Partial<Pick<Toast, 'tone' | 'action'>>) => void
  dismissToast: (id: number) => void
}

let nextToast = 1

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      expanded: {},
      paletteOpen: false,
      toasts: [],
      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      setExpanded: (id, open) => set((s) => ({ expanded: { ...s.expanded, [id]: open } })),
      setPalette: (paletteOpen) => set({ paletteOpen }),
      toast: (text, options) => {
        const id = nextToast++
        set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone: 'info', ...options }] }))
        setTimeout(
          () => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
          options?.action || options?.tone === 'error' ? 8000 : 4000,
        )
      },
      dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    }),
    {
      name: 'orbit-ui',
      partialize: ({ sidebarOpen, expanded }) => ({ sidebarOpen, expanded }),
    },
  ),
)
