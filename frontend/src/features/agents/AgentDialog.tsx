import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { inputClass, Select } from '@/components/fields'
import { Button, Dialog } from '@/components/ui'
import { useAiStatus } from '@/features/assistant/useAi'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Agent, AgentInput } from '@/types'
import { cx } from '@/utils'

import { useTools } from './useAgents'

const BLANK: AgentInput = {
  name: '',
  description: '',
  instructions: '',
  tools: ['search_workspace', 'read_page'],
  begin_with: [],
  model: null,
  max_steps: 6,
  timeout_seconds: 300,
  output: 'answer',
  suggest_tasks: false,
}
// These work without being told what to look for, so an agent can start with them.
const WORDLESS = ['tasks', 'calendar', 'plan', 'recent_changes']

export function AgentDialog({ agent, onClose }: { agent: Agent | null; onClose: () => void }) {
  const [form, setForm] = useState<AgentInput>(agent ?? BLANK)
  const [sure, setSure] = useState(false)
  const tools = useTools()
  const models = useAiStatus().data?.models ?? []
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const set = (change: Partial<AgentInput>) => setForm({ ...form, ...change })
  const done = {
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['agents'] })
      void client.invalidateQueries({ queryKey: ['agent-runs'] })
      onClose()
    },
    onError: (e: Error) => toast(e.message, { tone: 'error' as const }),
  }
  const save = useMutation({
    mutationFn: () => {
      const { name, description, instructions, model, max_steps, timeout_seconds } = form
      const { tools, begin_with, output, suggest_tasks } = form
      const body = {
        ...{ name, description, instructions, model, max_steps, timeout_seconds },
        ...{ tools, begin_with, output, suggest_tasks },
      }
      return agent ? api.updateAgent(agent.id, body) : api.createAgent(body)
    },
    ...done,
  })
  const remove = useMutation({ mutationFn: () => api.deleteAgent(agent!.id), ...done })

  return (
    <Dialog open wide="medium" onClose={onClose} title={agent ? 'Change agent' : 'New agent'}>
      <form
        className="space-y-4 text-[13px]"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        <Field label="Name">
          <input
            required
            maxLength={100}
            value={form.name}
            onChange={(e) => set({ name: e.target.value })}
            className={cx(inputClass, 'w-full')}
          />
        </Field>
        <Field label="What it is for">
          <input
            maxLength={300}
            value={form.description}
            onChange={(e) => set({ description: e.target.value })}
            className={cx(inputClass, 'w-full')}
          />
        </Field>
        <Field label="Instructions">
          <textarea
            required
            maxLength={8000}
            rows={5}
            placeholder="What should it write, and how?"
            value={form.instructions}
            onChange={(e) => set({ instructions: e.target.value })}
            className={cx(inputClass, 'field-sizing-content h-auto min-h-28 w-full py-1.5')}
          />
        </Field>
        <fieldset>
          <legend className="mb-1.5 font-medium">What it may do</legend>
          <ul className="space-y-1.5">
            {tools.data?.map((tool) => {
              const on = form.tools.includes(tool.name)
              return (
                <li key={tool.name} className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        set({
                          tools: on
                            ? form.tools.filter((t) => t !== tool.name)
                            : [...form.tools, tool.name],
                          begin_with: form.begin_with.filter((t) => t !== tool.name),
                        })
                      }
                    />
                    {tool.label}
                    {tool.internet && <span className="text-xs text-faint">uses the internet</span>}
                  </label>
                  {on && WORDLESS.includes(tool.name) && (
                    <label className="flex items-center gap-2 text-xs text-soft">
                      <input
                        type="checkbox"
                        checked={form.begin_with.includes(tool.name)}
                        onChange={(e) =>
                          set({
                            begin_with: e.target.checked
                              ? [...form.begin_with, tool.name]
                              : form.begin_with.filter((t) => t !== tool.name),
                          })
                        }
                      />
                      always, at the start
                    </label>
                  )}
                </li>
              )
            })}
          </ul>
        </fieldset>
        <fieldset className="space-y-1.5">
          <legend className="mb-1.5 font-medium">When it is done</legend>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.output === 'page'}
              onChange={(e) => set({ output: e.target.checked ? 'page' : 'answer' })}
            />
            Save what it wrote as a new page
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.suggest_tasks}
              onChange={(e) => set({ suggest_tasks: e.target.checked })}
            />
            Propose tasks, which I accept or dismiss
          </label>
        </fieldset>
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          <Field label="Most steps">
            <input
              type="number"
              required
              min={1}
              max={15}
              value={form.max_steps || ''}
              onChange={(e) => set({ max_steps: e.target.valueAsNumber || 0 })}
              className={cx(inputClass, 'w-20')}
            />
          </Field>
          <Field label="Most minutes">
            <input
              type="number"
              required
              min={1}
              max={30}
              value={Math.round(form.timeout_seconds / 60) || ''}
              onChange={(e) => set({ timeout_seconds: (e.target.valueAsNumber || 0) * 60 })}
              className={cx(inputClass, 'w-20')}
            />
          </Field>
          <Field label="Model">
            <Select
              value={form.model ?? ''}
              onChange={(e) => set({ model: e.target.value || null })}
            >
              <option value="">The one from Settings</option>
              {models.map((m) => (
                <option key={m.name}>{m.name}</option>
              ))}
              {form.model && !models.some((m) => m.name === form.model) && (
                <option>{form.model}</option>
              )}
            </Select>
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          {agent && (
            <Button
              variant="danger"
              className="mr-auto"
              onClick={() => (sure ? remove.mutate() : setSure(true))}
            >
              {sure ? 'Delete it and its runs' : 'Delete'}
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block font-medium">{label}</span>
      {children}
    </label>
  )
}
