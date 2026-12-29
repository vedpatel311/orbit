import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, CircleAlert, FileText, LoaderCircle, Plus, RotateCw, Square, X } from 'lucide-react'
import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'

import { Button, IconButton, Problem } from '@/components/ui'
import { Answer } from '@/features/assistant/Answer'
import { useOpenEntity } from '@/features/palette/useOpenEntity'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { AgentRun } from '@/types'
import { cx, timeAgo } from '@/utils'
import { dueLabel } from '@/utils/dates'

import { isActive, RUN_STATUS, useAgents, useRun, useStartRun, useTools } from './useAgents'

export function StatusDot({ status }: { status: AgentRun['status'] }) {
  if (status === 'running')
    return <LoaderCircle size={14} className="shrink-0 animate-spin text-accent" aria-hidden />
  return (
    <span
      aria-hidden
      className={cx(
        'mx-[3px] size-2 shrink-0 rounded-full',
        status === 'done' ? 'bg-accent' : status === 'failed' ? 'bg-danger' : 'bg-line',
      )}
    />
  )
}

const seconds = (run: AgentRun) =>
  run.started_at && run.ended_at
    ? Math.max(1, Math.round((Date.parse(run.ended_at) - Date.parse(run.started_at)) / 1000))
    : null

export function RunPage() {
  const { runId = '' } = useParams()
  const run = useRun(runId)
  const agent = useAgents().data?.find((a) => a.id === run.data?.agent_id)
  const tools = useTools().data
  const navigate = useNavigate()
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const start = useStartRun()
  const stop = useMutation({
    mutationFn: () => api.cancelRun(runId),
    onSettled: () => client.invalidateQueries({ queryKey: ['agent-run', runId] }),
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  const data = run.data
  const active = data && isActive(data)
  useEffect(() => {
    if (active !== false) return
    // It may have made a page.
    void client.invalidateQueries({ queryKey: ['pages'] })
    void client.invalidateQueries({ queryKey: ['agent-runs'] })
  }, [active, client])
  const took = data && seconds(data)

  return (
    <>
      <TopBar
        crumbs={[{ label: 'Agents', to: '/agents' }]}
        current={agent?.name ?? 'Run'}
        actions={
          data &&
          (active ? (
            <Button className="mr-1" disabled={stop.isPending} onClick={() => stop.mutate()}>
              <Square size={12} /> Stop
            </Button>
          ) : (
            <Button
              className="mr-1"
              disabled={start.isPending}
              onClick={() =>
                start.mutate({
                  agent: data.agent_id,
                  task: data.task,
                  page: data.page_id ?? undefined,
                })
              }
            >
              <RotateCw size={13} /> Run again
            </Button>
          ))
        }
      />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-8 py-7 max-sm:px-4">
          {run.error && <Problem error={run.error} retry={() => navigate('/agents')} />}
          {data && (
            <>
              {data.task && <h1 className="mb-1 text-lg font-semibold">{data.task}</h1>}
              <p role="status" className="flex items-center gap-1.5 text-xs text-faint">
                <StatusDot status={data.status} />
                {RUN_STATUS[data.status]}
                {!active && `, ${timeAgo(data.created_at)}`}
                {took && `, in ${took} ${took === 1 ? 'second' : 'seconds'}`}
                {data.model && ` with ${data.model}`}
              </p>
              {!!data.steps.length && (
                <ol aria-label="What it did" className="mt-5 space-y-1.5 text-[13px]">
                  {data.steps.map((step, i) => (
                    <li key={i} className="flex gap-2 text-soft">
                      {step.ok ? (
                        <Check size={14} className="mt-[3px] shrink-0 text-faint" />
                      ) : (
                        <CircleAlert size={14} className="mt-[3px] shrink-0 text-warn" />
                      )}
                      <span className="min-w-0 break-words">
                        {tools?.find((t) => t.name === step.tool)?.label ?? step.tool}
                        {step.input && ` “${step.input}”`}
                        <span className="text-faint">. {step.said}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {data.problem && (
                <p role="alert" className="mt-5 text-[13px] text-danger">
                  {data.problem}
                </p>
              )}
              {data.result && (
                <div className="mt-6 border-t border-line pt-6">
                  <Answer text={data.result} sources={data.sources} />
                </div>
              )}
              {data.result_page_id && (
                <Button className="mt-5" onClick={() => navigate(`/pages/${data.result_page_id}`)}>
                  <FileText size={14} /> Open the page it made
                </Button>
              )}
              <Ideas run={data} />
              <Sources run={data} />
            </>
          )}
        </div>
      </div>
    </>
  )
}

function Ideas({ run }: { run: AgentRun }) {
  const client = useQueryClient()
  const open = useOpenEntity()
  const toast = useUi((s) => s.toast)
  const decide = useMutation({
    mutationFn: ({ n, accept }: { n: number; accept: boolean }) =>
      api.decideIdea(run.id, n, accept),
    onSuccess: (next) => {
      client.setQueryData(['agent-run', run.id], next)
      void client.invalidateQueries({ queryKey: ['tasks'] })
      void client.invalidateQueries({ queryKey: ['next-tasks'] })
    },
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  if (!run.ideas.length) return null
  return (
    <section aria-label="Proposed tasks" className="mt-8">
      <h2 className="mb-1 text-xs font-medium text-faint">Proposed tasks</h2>
      <ul>
        {run.ideas.map((idea, n) => (
          <li
            key={n}
            className={cx(
              'flex items-center gap-2 border-b border-line py-2 text-[13px]',
              idea.status === 'dismissed' && 'text-faint line-through',
            )}
          >
            <span className="min-w-0 flex-1">
              {idea.title}
              {idea.due_date && (
                <span className="ml-2 text-xs text-faint">{dueLabel(idea.due_date)}</span>
              )}
            </span>
            {idea.status === 'open' && (
              <>
                <Button
                  aria-label={`Add ${idea.title}`}
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ n, accept: true })}
                >
                  <Plus size={13} /> Add
                </Button>
                <IconButton
                  icon={X}
                  label={`Dismiss ${idea.title}`}
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ n, accept: false })}
                />
              </>
            )}
            {idea.status === 'added' && (
              <Button onClick={() => void open('task', idea.task_id!)}>Open</Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Sources({ run }: { run: AgentRun }) {
  const open = useOpenEntity()
  const cited = run.sources.filter((s) => run.result.includes(`[${s.number}]`))
  if (!cited.length || isActive(run)) return null
  return (
    <section aria-label="Sources" className="mt-8">
      <h2 className="mb-1.5 text-xs font-medium text-faint">Sources</h2>
      <ol className="space-y-1 text-[13px]">
        {cited.map((s) => (
          <li key={s.number} className="flex gap-2">
            <span className="w-5 shrink-0 text-right text-faint tabular-nums">{s.number}</span>
            <button
              type="button"
              className="min-w-0 truncate text-left hover:underline"
              onClick={() => void open(s.kind, s.entity_id)}
            >
              {s.title}
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}
