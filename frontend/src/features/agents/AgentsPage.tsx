import { Bot, Pencil, Play, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { inputClass } from '@/components/fields'
import { Button, Empty, IconButton, Problem } from '@/components/ui'
import { useAiStatus } from '@/features/assistant/useAi'
import { TopBar } from '@/layouts/TopBar'
import type { Agent } from '@/types'
import { cx, timeAgo } from '@/utils'

import { AgentDialog } from './AgentDialog'
import { StatusDot } from './RunPage'
import { RUN_STATUS, useAgents, useRuns, useStartRun } from './useAgents'

export function AgentsPage() {
  const agents = useAgents()
  const runs = useRuns()
  const status = useAiStatus()
  const [editing, setEditing] = useState<Agent | 'new' | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const name = (id: string) => agents.data?.find((a) => a.id === id)?.name ?? 'Agent'

  return (
    <>
      <TopBar
        current="Agents"
        heading
        actions={
          <Button className="mr-1" onClick={() => setEditing('new')}>
            <Plus size={14} /> New agent
          </Button>
        }
      />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-8 py-7 max-sm:px-4">
          {agents.error && <Problem error={agents.error} retry={() => void agents.refetch()} />}
          {status.data?.problem && (
            <p role="status" className="mb-4 rounded-md bg-hover px-3 py-2 text-[13px] text-soft">
              {status.data.problem} Agents need the local model.
            </p>
          )}
          {agents.data?.length === 0 && (
            <Empty title="No agents" icon={Bot}>
              An agent looks things up for you in a few steps and writes down what it found.
            </Empty>
          )}
          <ul className="space-y-2">
            {agents.data?.map((agent) => (
              <li key={agent.id} className="rounded-lg bg-raised shadow-lift">
                <div className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[13px] font-medium">{agent.name}</h2>
                    <p className="mt-0.5 text-[13px] text-soft">{agent.description}</p>
                  </div>
                  <IconButton
                    icon={Pencil}
                    label={`Change ${agent.name}`}
                    onClick={() => setEditing(agent)}
                  />
                  <Button
                    aria-label={`Use ${agent.name}`}
                    aria-expanded={picked === agent.id}
                    onClick={() => setPicked(picked === agent.id ? null : agent.id)}
                  >
                    <Play size={13} /> Use
                  </Button>
                </div>
                {picked === agent.id && <StartForm agent={agent} />}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-faint">
            Agents run on this computer, one at a time. They only read while they work. What they
            propose is added when you accept it.
          </p>
          {!!runs.data?.length && (
            <>
              <h2 className="mt-9 mb-1 text-xs font-medium text-faint">Runs</h2>
              <ul>
                {runs.data.map((run) => (
                  <li key={run.id} className="border-b border-line">
                    <Link
                      to={`/agents/runs/${run.id}`}
                      className="flex items-center gap-3 px-1 py-2.5 text-[13px] hover:bg-hover"
                    >
                      <StatusDot status={run.status} />
                      <span className="shrink-0 font-medium">{name(run.agent_id)}</span>
                      <span className="min-w-0 flex-1 truncate text-soft">{run.task}</span>
                      <span className="shrink-0 text-xs text-faint">
                        {run.status !== 'done' && `${RUN_STATUS[run.status]}, `}
                        {timeAgo(run.created_at)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
      {editing && (
        <AgentDialog agent={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </>
  )
}

/** What to do, for one agent. Some know without being told. */
export function StartForm({ agent, page }: { agent: Agent; page?: string }) {
  const start = useStartRun()
  const [task, setTask] = useState('')
  const optional = !!page || agent.begin_with.length > 0
  const web = agent.tools.includes('read_link')
  const submit = () => {
    if (optional || task.trim()) start.mutate({ agent: agent.id, task, page })
  }
  return (
    <form
      className="flex items-end gap-2 px-4 pb-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <textarea
        autoFocus
        rows={2}
        maxLength={4000}
        aria-label="What should it do?"
        placeholder={
          optional
            ? 'Anything to pay attention to? (optional)'
            : web
              ? 'What do you want to know? You can add links.'
              : 'What do you want to know?'
        }
        value={task}
        onChange={(e) => setTask(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            submit()
          }
        }}
        className={cx(inputClass, 'field-sizing-content h-auto max-h-60 flex-1 resize-none py-1.5')}
      />
      <Button
        type="submit"
        variant="primary"
        disabled={start.isPending || (!optional && !task.trim())}
      >
        Start
      </Button>
    </form>
  )
}
