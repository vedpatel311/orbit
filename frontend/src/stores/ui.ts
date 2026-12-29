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
  /** What the palette starts with, e.g. a tag to look up. */
  paletteQuery: string
  addingTask: boolean
  toasts: Toast[]
  toggleSidebar: () => void
  setExpanded: (id: string, open: boolean) => void
  setPalette: (open: boolean, query?: string) => void
  setAddingTask: (open: boolean) => void
  toast: (text: string, options?: Partial<Pick<Toast, 'tone' | 'action'>>) => void
  dismissToast: (id: number) => void
}

/** Too narrow for the sidebar to stand beside the content; it lies over it instead. */
export const isNarrow = () => window.matchMedia?.('(max-width: 767px)').matches ?? false

let nextToast = 1

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      sidebarOpen: !isNarrow(),
      expanded: {},
      paletteOpen: false,
      addingTask: false,
      paletteQuery: '',
      toasts: [],
      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      setExpanded: (id, open) => set((s) => ({ expanded: { ...s.expanded, [id]: open } })),
      setPalette: (paletteOpen, paletteQuery = '') => set({ paletteOpen, paletteQuery }),
      setAddingTask: (addingTask) => set({ addingTask }),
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
