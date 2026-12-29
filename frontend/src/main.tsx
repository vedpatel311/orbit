import './styles/index.css'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { registerSW } from 'virtual:pwa-register'

import { HomePage } from '@/features/home/HomePage'
import { PageView } from '@/features/pages/PageView'
import { TrashPage } from '@/features/pages/TrashPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { AppShell } from '@/layouts/AppShell'
import { TopBar } from '@/layouts/TopBar'
import { useUi } from '@/stores/ui'

const client = new QueryClient({
  defaultOptions: {
    // The server is on this machine, so the browser being offline changes nothing.
    queries: { staleTime: 10_000, retry: 1, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
})

const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/pages/:pageId', element: <PageView /> },
      { path: '/trash', element: <TrashPage /> },
      { path: '/settings', element: <SettingsPage /> },
      {
        path: '*',
        element: (
          <>
            <TopBar />
            <p className="py-24 text-center text-soft">
              There’s nothing at this address.{' '}
              <Link to="/" className="underline">
                Go home
              </Link>
            </p>
          </>
        ),
      },
    ],
  },
])

const updateApp = registerSW({
  onNeedRefresh: () =>
    useUi.getState().toast('A new version of Orbit is ready', {
      action: { label: 'Reload', run: () => void updateApp(true) },
    }),
})

// A window brought back from the browser's page cache may hold an outdated page version.
window.addEventListener('pageshow', (event) => event.persisted && location.reload())

// No StrictMode: its simulated remount would run draft recovery twice.
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)
