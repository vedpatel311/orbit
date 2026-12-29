import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Ellipsis,
  FileSearch,
  LoaderCircle,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Undo2,
  Unplug,
} from 'lucide-react'
import { useEffect, useEffectEvent, useState } from 'react'
import { useNavigate } from 'react-router'

import { inputClass, Select } from '@/components/fields'
import { Button, Dialog, IconButton, Menu } from '@/components/ui'
import { useAgents } from '@/features/agents/useAgents'
import { REPEAT_CHOICES, repeatWords } from '@/features/automations/words'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Living, LivingInput } from '@/types'
import { cx, timeAgo } from '@/utils'

const useLiving = (pageId: string) =>
  useQuery({
    queryKey: ['living', pageId],
    queryFn: () => api.living(pageId),
    refetchInterval: ({ state }) => (state.data ? (state.data.refreshing ? 1500 : 10_000) : false),
  })

/** Says who keeps this page up to date, how fresh it is, and lets the user steer it. */
export function LivingBar({
  pageId,
  beforeChange,
  onVersion,
  onEdit,
}: {
  pageId: string
  /** Saves what is being typed, so that Orbit's text goes into the newest page. */
  beforeChange: () => Promise<void>
  /** Told which version the server has. */
  onVersion: (version: number) => void
  onEdit: () => void
}) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const toast = useUi((s) => s.toast)
  const { data: living } = useLiving(pageId)
  const act = useMutation({
    mutationFn: async (run: () => Promise<Living | void>) => {
      await beforeChange()
      return run()
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['living', pageId] }),
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  const tell = useEffectEvent(onVersion)
  const version = living?.page_version
  useEffect(() => {
    if (version) tell(version)
  }, [version])

  if (!living) return null
  const { agent, refreshing, refreshed_at, sources, paused, next_run_at, problem } = living
  const { shown_run_id } = living
  const settings: LivingInput = {
    agent_id: living.agent_id,
    task: living.task,
    repeat: living.repeat,
    time: living.time,
    paused,
  }
  const state = [
    refreshing
      ? 'refreshing now'
      : refreshed_at
        ? `refreshed ${timeAgo(refreshed_at)}${sources ? ` from ${sources} source${sources === 1 ? '' : 's'}` : ''}`
        : 'not written yet',
    paused
      ? 'paused'
      : next_run_at &&
        `next ${new Date(next_run_at).toLocaleString(undefined, {
          weekday: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })}`,
  ].filter(Boolean)

  return (
    <section
      aria-label="Living page"
      className="mt-3 flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs text-soft shadow-lift"
    >
      <div className="min-w-0 flex-1">
        <span className="font-medium text-ink">{agent}</span> keeps this up to date,{' '}
        {state.join(', ')}.
        {problem && <p className="mt-0.5 text-warn">Last refresh failed: {problem}</p>}
      </div>
      <Button
        className="h-7 text-xs"
        disabled={refreshing || act.isPending}
        onClick={() => act.mutate(() => api.refreshLiving(pageId))}
      >
        {refreshing ? <LoaderCircle size={13} className="animate-spin" /> : <RefreshCw size={13} />}
        Refresh
      </Button>
      <Menu
        align="end"
        trigger={<IconButton icon={Ellipsis} label="Living page actions" tip={false} />}
        items={[
          ...(living.can_undo
            ? [
                {
                  label: 'Undo the last refresh',
                  icon: Undo2,
                  onSelect: () => act.mutate(() => api.undoLiving(pageId)),
                },
              ]
            : []),
          ...(shown_run_id
            ? [
                {
                  label: 'How it was written',
                  icon: FileSearch,
                  onSelect: () => void navigate(`/agents/runs/${shown_run_id}`),
                },
              ]
            : []),
          ...(living.repeat
            ? [
                {
                  label: paused ? 'Resume' : 'Pause',
                  icon: paused ? Play : Pause,
                  onSelect: () =>
                    act.mutate(() => api.setLiving(pageId, { ...settings, paused: !paused })),
                },
              ]
            : []),
          { label: 'Change', icon: Pencil, onSelect: onEdit },
          'separator',
          {
            label: 'Stop keeping it up to date',
            icon: Unplug,
            onSelect: () => act.mutate(() => api.stopLiving(pageId)),
          },
        ]}
      />
    </section>
  )
}

export function LivingDialog({ pageId, onClose }: { pageId: string; onClose: () => void }) {
  const agents = useAgents().data
  const living = useLiving(pageId)
  if (!agents?.length || living.isPending) return null
  const start: LivingInput = living.data ?? {
    agent_id: (agents.find((a) => a.name === 'Research') ?? agents[0]!).id,
    task: '',
    repeat: 'FREQ=DAILY',
    time: '08:00',
    paused: false,
  }
  return <LivingForm pageId={pageId} start={start} isNew={!living.data} onClose={onClose} />
}

function LivingForm({
  pageId,
  start,
  isNew,
  onClose,
}: {
  pageId: string
  start: LivingInput
  isNew: boolean
  onClose: () => void
}) {
  const client = useQueryClient()
  const agents = useAgents().data ?? []
  const [form, setForm] = useState(start)
  const set = (change: Partial<LivingInput>) => setForm({ ...form, ...change })
  const agent = agents.find((a) => a.id === form.agent_id)
  const save = useMutation({
    mutationFn: async () => {
      const { agent_id, task, repeat, time, paused } = form
      await api.setLiving(pageId, { agent_id, task, repeat, time, paused })
      if (isNew) await api.refreshLiving(pageId)
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['living', pageId] })
      onClose()
    },
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title="Keep this page up to date"
      description="An agent writes a part of this page and rewrites it when it’s time. What you write yourself stays, and so does anything you change in its part."
    >
      <form
        className="space-y-4 text-[13px]"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        <label className="block">
          <span className="mb-1 block font-medium">Agent</span>
          <Select
            className={cx(inputClass, 'ml-0 w-full')}
            value={form.agent_id}
            onChange={(e) => set({ agent_id: e.target.value })}
          >
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
          {agent && <span className="mt-1 block text-xs text-faint">{agent.description}</span>}
        </label>
        <label className="block">
          <span className="mb-1 block font-medium">What should it keep up to date?</span>
          <textarea
            rows={2}
            maxLength={4000}
            placeholder="For example: what I know about the kitchen refit, and what is undecided"
            value={form.task}
            onChange={(e) => set({ task: e.target.value })}
            className={cx(inputClass, 'field-sizing-content h-auto w-full py-1.5')}
          />
        </label>
        <div className="flex items-center gap-2">
          <Select
            aria-label="How often"
            className={cx(inputClass, 'ml-0')}
            value={form.repeat ?? ''}
            onChange={(e) => set({ repeat: e.target.value || null })}
          >
            {REPEAT_CHOICES.map((rule) => (
              <option key={rule} value={rule}>
                {repeatWords(rule)}
              </option>
            ))}
            <option value="">only when I refresh it</option>
          </Select>
          {form.repeat && (
            <input
              type="time"
              required
              aria-label="Time"
              className={inputClass}
              value={form.time}
              onChange={(e) => set({ time: e.target.value })}
            />
          )}
        </div>
        {save.error && (
          <p role="alert" className="text-danger">
            {save.error.message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            {isNew ? 'Write it now' : 'Save'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
