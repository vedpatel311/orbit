import { useMutation } from '@tanstack/react-query'
import { Ellipsis, LoaderCircle, Pencil, Play, Plus, Square, Trash2, Zap } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { inputClass } from '@/components/fields'
import { Button, Dialog, Empty, IconButton, Menu, Problem } from '@/components/ui'
import { useAgents } from '@/features/agents/useAgents'
import { useAiStatus } from '@/features/assistant/useAi'
import { useDatabases } from '@/features/databases/useDatabases'
import { useOpenEntity } from '@/features/palette/useOpenEntity'
import { useProjects } from '@/features/tasks/useTasks'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Automation, AutomationInput, AutomationRun } from '@/types'
import { cx, timeAgo } from '@/utils'

import { AutomationDialog, BLANK } from './AutomationDialog'
import { isOpen, useAutomationActions, useAutomationRuns, useAutomations } from './useAutomations'
import { sentence } from './words'

type Editing = { id?: string; start: AutomationInput; unsure?: string[] }

const whenLabel = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

export function AutomationsPage() {
  const list = useAutomations()
  const runs = useAutomationRuns()
  const agents = useAgents().data ?? []
  const projects = useProjects().data ?? []
  const databases = useDatabases().data ?? []
  const model = useAiStatus().data?.ready ?? false
  const toast = useUi((s) => s.toast)
  const { save, remove, run } = useAutomationActions()
  const [editing, setEditing] = useState<Editing | null>(null)
  const [removing, setRemoving] = useState<Automation | null>(null)
  const [wish, setWish] = useState('')
  const draft = useMutation({
    mutationFn: () => api.draftAutomation(wish),
    onSuccess: ({ automation, unsure }) => setEditing({ start: automation, unsure }),
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  const name = (id: string) => list.data?.find((a) => a.id === id)?.name ?? 'Automation'

  return (
    <>
      <TopBar
        current="Automations"
        heading
        actions={
          <Button className="mr-1" onClick={() => setEditing({ start: BLANK })}>
            <Plus size={14} /> New automation
          </Button>
        }
      />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-8 py-7 max-sm:px-4">
          {model && (
            <form
              className="mb-6 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (wish.trim().length > 2) draft.mutate()
              }}
            >
              <input
                aria-label="Describe an automation"
                placeholder="Describe one, like “every Friday at five, write my weekly review”"
                maxLength={1000}
                value={wish}
                onChange={(e) => setWish(e.target.value)}
                className={cx(inputClass, 'min-w-0 flex-1')}
              />
              <Button type="submit" disabled={draft.isPending || wish.trim().length < 3}>
                {draft.isPending && <LoaderCircle size={13} className="animate-spin" />}
                {draft.isPending ? 'Setting it up…' : 'Set up'}
              </Button>
            </form>
          )}
          {list.error && <Problem error={list.error} retry={() => void list.refetch()} />}
          {list.data?.length === 0 && (
            <Empty title="No automations yet" icon={Zap}>
              Let Orbit do something by itself, at a set time or when something happens. You see
              what it will do before you switch it on.
            </Empty>
          )}
          <ul className="space-y-2">
            {list.data?.map((item) => (
              <li key={item.id} className="rounded-lg bg-raised px-4 py-3 shadow-lift">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={`${item.name} is on`}
                    checked={
                      // Moves at once, not when the server has answered.
                      save.isPending && save.variables.id === item.id
                        ? (save.variables.body.enabled ?? item.enabled)
                        : item.enabled
                    }
                    onChange={() => save.mutate({ id: item.id, body: { enabled: !item.enabled } })}
                    className="switch mt-0.5"
                  />
                  <div className={cx('min-w-0 flex-1', !item.enabled && 'opacity-60')}>
                    <h2 className="text-[13px] font-medium">{item.name}</h2>
                    <p className="mt-0.5 text-[13px] text-soft">
                      {sentence(item, agents, projects, databases)}
                    </p>
                    {item.next_run_at && (
                      <p className="mt-0.5 text-xs text-faint">
                        Next: {whenLabel(item.next_run_at)}
                      </p>
                    )}
                    {item.problem && <p className="mt-1 text-xs text-warn">{item.problem}</p>}
                  </div>
                  <Menu
                    align="end"
                    trigger={
                      <IconButton icon={Ellipsis} label={`Actions for ${item.name}`} tip={false} />
                    }
                    items={[
                      { label: 'Run now', icon: Play, onSelect: () => run.mutate(item.id) },
                      {
                        label: 'Change',
                        icon: Pencil,
                        onSelect: () => setEditing({ id: item.id, start: item }),
                      },
                      'separator',
                      {
                        label: 'Delete',
                        icon: Trash2,
                        danger: true,
                        onSelect: () => setRemoving(item),
                      },
                    ]}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-faint">
            Automations run while Orbit is running and this Mac is awake. Nothing that an automation
            or agent makes starts another one.
          </p>
          {!!runs.data?.length && (
            <section aria-label="History" className="mt-9">
              <h2 className="mb-1 text-xs font-medium text-faint">History</h2>
              <ul>
                {runs.data.map((r) => (
                  <Run key={r.id} run={r} name={name(r.automation_id)} />
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
      {editing && <AutomationDialog {...editing} onClose={() => setEditing(null)} />}
      {removing && (
        <Dialog
          open
          onClose={() => setRemoving(null)}
          title={`Delete “${removing.name}”?`}
          description="Its history goes with it. What it made stays."
        >
          <div className="flex justify-end gap-2">
            <Button onClick={() => setRemoving(null)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                remove.mutate(removing.id)
                setRemoving(null)
              }}
            >
              Delete
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}

const STATUS: Record<AutomationRun['status'], string> = {
  waiting: 'Waiting',
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  skipped: 'Skipped',
  cancelled: 'Stopped',
}

function Run({ run, name }: { run: AutomationRun; name: string }) {
  const open = useOpenEntity()
  const { cancel } = useAutomationActions()
  const again = run.status === 'waiting' && run.attempts > 0
  const later =
    run.status === 'waiting' && Date.parse(run.due_at) > Date.parse(run.created_at) + 5000
  return (
    <li className="border-b border-line px-1 py-2.5 text-[13px]">
      <div className="flex items-baseline gap-3">
        <span className="font-medium">{name}</span>
        <span className="min-w-0 flex-1 truncate text-soft">{run.reason}</span>
        <span
          className={cx('shrink-0 text-xs', run.status === 'failed' ? 'text-danger' : 'text-faint')}
        >
          {STATUS[run.status]}
          {later
            ? ` until ${new Date(run.due_at).toLocaleTimeString(undefined, { timeStyle: 'short' })}`
            : `, ${timeAgo(run.created_at)}`}
        </span>
        {isOpen(run) && (
          <IconButton
            icon={Square}
            label="Stop"
            className="-my-1 self-center"
            onClick={() => cancel.mutate(run.id)}
          />
        )}
      </div>
      {run.problem && (
        <p className="mt-0.5 text-xs text-faint">
          {run.problem}
          {again && ' Orbit tries again.'}
        </p>
      )}
      {run.steps.some((s) => s.said) && (
        <ul className="mt-1 space-y-0.5 text-xs text-faint">
          {run.steps
            .filter((s) => s.said)
            .map((s, i) => (
              <li key={i}>
                {s.agent_run_id ? (
                  <Link
                    to={`/agents/runs/${s.agent_run_id}`}
                    className="underline underline-offset-2 hover:text-ink"
                  >
                    {s.status === 'done' ? 'See what the agent wrote' : s.said}
                  </Link>
                ) : s.made ? (
                  <button
                    type="button"
                    className="underline underline-offset-2 hover:text-ink"
                    onClick={() => void open(s.made!.kind, s.made!.id)}
                  >
                    {s.said}
                  </button>
                ) : (
                  s.said
                )}
              </li>
            ))}
        </ul>
      )}
    </li>
  )
}
