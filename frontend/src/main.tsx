import './styles/index.css'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { registerSW } from 'virtual:pwa-register'

import { AgentsPage } from '@/features/agents/AgentsPage'
import { RunPage } from '@/features/agents/RunPage'
import { AssistantPage } from '@/features/assistant/AssistantPage'
import { AutomationsPage } from '@/features/automations/AutomationsPage'
import { CalendarPage } from '@/features/calendar/CalendarPage'
import { CanvasesPage } from '@/features/canvas/CanvasesPage'
import { CanvasPage } from '@/features/canvas/CanvasPage'
import { DatabasePage } from '@/features/databases/DatabasePage'
import { DatabasesPage } from '@/features/databases/DatabasesPage'
import { FilesPage } from '@/features/files/FilesPage'
import { HomePage } from '@/features/home/HomePage'
import { InboxPage } from '@/features/inbox/InboxPage'
import { KnowledgePage } from '@/features/knowledge/KnowledgePage'
import { PageView } from '@/features/pages/PageView'
import { TrashPage } from '@/features/pages/TrashPage'
import { ProjectPage } from '@/features/projects/ProjectPage'
import { ProjectsPage } from '@/features/projects/ProjectsPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { TasksPage } from '@/features/tasks/TasksPage'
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

// Changes that wait their turn would be lost with the page.
window.addEventListener('beforeunload', (e) => {
  if (client.isMutating({ predicate: (m) => Boolean(m.options.scope) })) e.preventDefault()
})

const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/pages/:pageId', element: <PageView /> },
      { path: '/ask/:conversationId?', element: <AssistantPage /> },
      { path: '/inbox', element: <InboxPage /> },
      { path: '/tasks', element: <TasksPage /> },
      { path: '/projects', element: <ProjectsPage /> },
      { path: '/projects/:projectId', element: <ProjectPage /> },
      { path: '/calendar', element: <CalendarPage /> },
      { path: '/knowledge', element: <KnowledgePage /> },
      { path: '/canvas', element: <CanvasesPage /> },
      { path: '/canvas/:canvasId', element: <CanvasPage /> },
      { path: '/files', element: <FilesPage /> },
      { path: '/databases', element: <DatabasesPage /> },
      { path: '/databases/:databaseId', element: <DatabasePage /> },
      { path: '/agents', element: <AgentsPage /> },
      { path: '/agents/runs/:runId', element: <RunPage /> },
      { path: '/automations', element: <AutomationsPage /> },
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
