import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Folders, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { inputClass, Select, Tabs } from '@/components/fields'
import { OrbitRing } from '@/components/OrbitRing'
import { Button, Dialog, Empty, Problem } from '@/components/ui'
import { useProjects } from '@/features/tasks/useTasks'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Project, ProjectStatus } from '@/types'
import { cx } from '@/utils'
import { dueLabel, today } from '@/utils/dates'

export const PROJECT_STATUSES: Record<ProjectStatus, string> = {
  active: 'Active',
  planned: 'Planned',
  paused: 'Paused',
  completed: 'Completed',
}
const VIEWS = { list: 'List', table: 'Table', board: 'Board' }
type View = keyof typeof VIEWS

export function useProjectUpdate() {
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  return useMutation({
    mutationFn: ({ id, ...change }: { id: string } & Parameters<typeof api.updateProject>[1]) =>
      api.updateProject(id, change),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['projects'] })
      void client.invalidateQueries({ queryKey: ['project'] })
    },
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
}

export function progressText(p: Project) {
  const parts = []
  if (p.task_total) parts.push(`${p.task_done} of ${p.task_total} tasks`)
  if (p.milestone_total) parts.push(`${p.milestone_done} of ${p.milestone_total} milestones`)
  return parts.join(', ') || 'No tasks yet'
}

export function ProjectsPage() {
  const projects = useProjects()
  const [params, setParams] = useSearchParams()
  const creating = params.has('new')
  const requested = params.get('view') as View
  const view: View = requested in VIEWS ? requested : 'list'
  const items = projects.data ?? []
  const groups = (Object.keys(PROJECT_STATUSES) as ProjectStatus[]).map((status) => ({
    status,
    items: items.filter((p) => p.status === status),
  }))

  return (
    <>
      <TopBar
        current="Projects"
        heading
        actions={
          <Button
            variant="primary"
            className="mr-1"
            onClick={() => setParams({ view, new: '1' }, { replace: true })}
          >
            <Plus size={14} /> New project
          </Button>
        }
      >
        <Tabs
          label="View"
          value={view}
          options={VIEWS}
          onChange={(next) => setParams({ view: next }, { replace: true })}
        />
      </TopBar>
      <div className="flex-1 overflow-y-auto">
        <div className={cx(view === 'board' && 'p-4', view === 'table' && 'px-6 py-2')}>
          {projects.error && <Problem error={projects.error} retry={() => projects.refetch()} />}
          {projects.data?.length === 0 && (
            <Empty title="No projects yet" icon={Folders}>
              A project brings tasks, milestones and pages together, and shows how far along they
              are.
            </Empty>
          )}
          {view === 'table' && items.length > 0 && <Table items={items} />}
          {view === 'list' &&
            groups
              .filter((g) => g.items.length)
              .map((group) => (
                <section key={group.status}>
                  <h2 className="flex h-8 items-center gap-2 border-b border-line bg-side px-6 text-[12.5px] font-semibold">
                    {PROJECT_STATUSES[group.status]}
                    <span className="font-normal text-faint tabular-nums">
                      {group.items.length}
                    </span>
                  </h2>
                  <ul>
                    {group.items.map((p) => (
                      <li key={p.id}>
                        <Link
                          to={`/projects/${p.id}`}
                          className="flex items-center gap-4 border-b border-line/70 px-6 py-3 hover:bg-hover"
                        >
                          <OrbitRing value={p.progress} color={p.color} size={34} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{p.name}</span>
                            <span className="block truncate text-[13px] text-faint">
                              {p.summary || 'No summary yet'}
                            </span>
                          </span>
                          <span className="text-xs text-faint max-md:hidden">
                            {progressText(p)}
                          </span>
                          <span className="min-w-20 text-right">
                            <Due project={p} />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
          {view === 'board' && items.length > 0 && (
            <div className="grid grid-cols-4 gap-3">
              {groups.map((group) => (
                <section
                  key={group.status}
                  aria-label={PROJECT_STATUSES[group.status]}
                  className="min-w-0 rounded-lg bg-side p-2"
                >
                  <h2 className="h-8 px-2 pt-1 text-[13px] font-semibold">
                    {PROJECT_STATUSES[group.status]}{' '}
                    <span className="ml-1 font-normal text-faint">{group.items.length}</span>
                  </h2>
                  {group.items.map((p) => (
                    <div
                      key={p.id}
                      className="mb-2 rounded-lg bg-raised p-3 text-[13px] shadow-lift"
                    >
                      <Link
                        to={`/projects/${p.id}`}
                        className="flex items-start gap-2.5 font-medium break-words"
                      >
                        <OrbitRing value={p.progress} color={p.color} size={20} />
                        {p.name}
                      </Link>
                      <p className="mt-1 mb-1 text-xs text-faint">{progressText(p)}</p>
                      <StatusSelect project={p} />
                    </div>
                  ))}
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
      {creating && <NewProject onClose={() => setParams({ view }, { replace: true })} />}
    </>
  )
}

function Due({ project }: { project: Project }) {
  const late = project.due_date && project.status !== 'completed' && project.due_date < today()
  return (
    <span className={cx('text-right text-xs', late ? 'text-danger' : 'text-faint')}>
      {project.due_date && dueLabel(project.due_date)}
    </span>
  )
}

export function StatusSelect({ project }: { project: Project }) {
  const update = useProjectUpdate()
  return (
    <Select
      aria-label={`Status of ${project.name}`}
      value={project.status}
      onChange={(e) => update.mutate({ id: project.id, status: e.target.value as ProjectStatus })}
    >
      {Object.entries(PROJECT_STATUSES).map(([key, text]) => (
        <option key={key} value={key}>
          {text}
        </option>
      ))}
    </Select>
  )
}

function Table({ items }: { items: Project[] }) {
  return (
    <table className="w-full text-left text-[13px]">
      <thead className="border-b border-line text-xs text-faint">
        <tr>
          {['Name', 'Status', 'Tasks', 'Milestones', 'Progress', 'Due'].map((h) => (
            <th key={h} className="py-2 pr-4 font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {items.map((p) => (
          <tr key={p.id} className="border-b border-line">
            <td className="py-2 pr-4 font-medium">
              <Link to={`/projects/${p.id}`} className="flex items-center gap-2.5 hover:underline">
                <OrbitRing value={p.progress} color={p.color} size={18} />
                {p.name}
              </Link>
            </td>
            <td className="pr-4">
              <StatusSelect project={p} />
            </td>
            <td className="pr-4 tabular-nums">
              {p.task_done}/{p.task_total}
            </td>
            <td className="pr-4 tabular-nums">
              {p.milestone_done}/{p.milestone_total}
            </td>
            <td className="pr-4 tabular-nums">
              {p.progress === null ? '' : `${Math.round(p.progress * 100)}%`}
            </td>
            <td>{p.due_date && dueLabel(p.due_date)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function NewProject({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('')
  const client = useQueryClient()
  const navigate = useNavigate()
  const create = useMutation({
    mutationFn: api.createProject,
    onSuccess: (project) => {
      void client.invalidateQueries({ queryKey: ['projects'] })
      navigate(`/projects/${project.id}`)
    },
  })
  return (
    <Dialog open onClose={onClose} title="New project">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) create.mutate({ name })
        }}
      >
        <input
          autoFocus
          aria-label="Project name"
          placeholder="Project name"
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={cx(inputClass, 'h-9 w-full')}
        />
        {create.error && <p className="mt-2 text-danger">{create.error.message}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" disabled={!name.trim() || create.isPending}>
            Create project
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
