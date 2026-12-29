import { Plus, X } from 'lucide-react'
import { useState } from 'react'

import { inputClass, Select } from '@/components/fields'
import { Button, Dialog, IconButton } from '@/components/ui'
import { useAgents } from '@/features/agents/useAgents'
import { useDatabases } from '@/features/databases/useDatabases'
import { useProjects } from '@/features/tasks/useTasks'
import type { Action, AutomationInput, Condition, Trigger } from '@/types'
import { cx } from '@/utils'
import { today } from '@/utils/dates'

import { useAutomationActions } from './useAutomations'
import { DOES, REPEAT_CHOICES, repeatWords, sentence, STARTS } from './words'

export const BLANK: AutomationInput = {
  name: '',
  enabled: false,
  trigger: { kind: 'schedule', repeat: 'FREQ=DAILY', time: '09:00' },
  conditions: [],
  actions: [{ kind: 'task', title: '', due_in_days: 0, project_id: null }],
  missed: 'run',
}

/** Whether a condition can ever be met by what starts the automation. */
function fits(kind: Trigger['kind'], field: Condition['field']) {
  if (kind === 'schedule') return false
  if (field === 'database') return kind === 'record_added'
  if (field === 'project') return kind.startsWith('task_')
  return field === 'text' || kind === 'page_edited' || kind.startsWith('task_')
}

export function AutomationDialog({
  id,
  start,
  unsure = [],
  onClose,
}: {
  id?: string
  start: AutomationInput
  unsure?: string[]
  onClose: () => void
}) {
  const [form, setForm] = useState(start)
  const agents = useAgents().data ?? []
  const projects = useProjects().data ?? []
  const databases = useDatabases().data ?? []
  const { save } = useAutomationActions()
  const set = (change: Partial<AutomationInput>) => setForm({ ...form, ...change })
  const { trigger, conditions, actions } = form
  // The first one is where choosing "only in" starts.
  const places = (kind: Trigger['kind'], field: string) =>
    field === 'database' && kind === 'record_added'
      ? databases
      : field === 'project' && kind.startsWith('task_')
        ? projects
        : []

  const submit = (enabled: boolean) => {
    const { name, missed } = form
    save.mutate(
      { id, body: { name, trigger, conditions, actions, missed, enabled } },
      { onSuccess: onClose },
    )
  }
  const setAction = (n: number, action: Action) =>
    set({ actions: actions.map((a, i) => (i === n ? action : a)) })
  const setCondition = (n: number, condition: Condition) =>
    set({ conditions: conditions.map((c, i) => (i === n ? condition : c)) })
  const blankAction = (kind: Action['kind']): Action => {
    if (kind === 'agent') return { kind, agent_id: agents[0]?.id ?? '', task: '' }
    if (kind === 'task') return { kind, title: '', due_in_days: 0, project_id: null }
    if (kind === 'page') return { kind, title: '', text: '' }
    return { kind }
  }

  return (
    <Dialog
      open
      wide="medium"
      onClose={onClose}
      title={id ? 'Change automation' : 'New automation'}
      description={sentence(form, agents, projects, databases)}
    >
      <form
        className="space-y-5 text-[13px]"
        onSubmit={(e) => {
          e.preventDefault()
          submit(true)
        }}
      >
        {unsure.length > 0 && (
          <ul className="rounded-md bg-hover px-3 py-2 text-soft">
            {unsure.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
        <label className="block">
          <span className="mb-1 block font-medium">Name</span>
          <input
            required
            maxLength={200}
            value={form.name}
            onChange={(e) => set({ name: e.target.value })}
            className={cx(inputClass, 'w-full')}
          />
        </label>

        <fieldset className="space-y-2">
          <legend className="mb-1 font-medium">When</legend>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              boxed
              aria-label="What starts it"
              value={trigger.kind}
              onChange={(e) => {
                const kind = e.target.value as Trigger['kind']
                set({
                  trigger: kind === 'schedule' ? BLANK.trigger : { kind },
                  conditions: conditions.filter((c) => fits(kind, c.field)),
                })
              }}
            >
              {Object.entries(STARTS).map(([kind, text]) => (
                <option key={kind} value={kind}>
                  {text}
                </option>
              ))}
            </Select>
            {trigger.kind === 'schedule' && (
              <>
                <Select
                  boxed
                  aria-label="Which days"
                  value={trigger.repeat ?? ''}
                  onChange={(e) =>
                    set({
                      trigger: {
                        ...trigger,
                        repeat: e.target.value || null,
                        from: e.target.value ? null : (trigger.from ?? today()),
                      },
                    })
                  }
                >
                  {[
                    ...new Set([...REPEAT_CHOICES, ...(trigger.repeat ? [trigger.repeat] : [])]),
                  ].map((rule) => (
                    <option key={rule} value={rule}>
                      {repeatWords(rule)}
                    </option>
                  ))}
                  <option value="">once</option>
                </Select>
                {!trigger.repeat && (
                  <input
                    type="date"
                    required
                    aria-label="Date"
                    min={today()}
                    value={trigger.from ?? ''}
                    onChange={(e) => set({ trigger: { ...trigger, from: e.target.value } })}
                    className={inputClass}
                  />
                )}
                <input
                  type="time"
                  required
                  aria-label="Time"
                  value={trigger.time}
                  onChange={(e) => set({ trigger: { ...trigger, time: e.target.value } })}
                  className={inputClass}
                />
              </>
            )}
          </div>
          {trigger.kind === 'schedule' ? (
            <label className="flex items-center gap-2 text-soft">
              <input
                type="checkbox"
                checked={form.missed === 'run'}
                onChange={(e) => set({ missed: e.target.checked ? 'run' : 'skip' })}
              />
              If Orbit wasn’t running at that time, do it once afterwards
            </label>
          ) : (
            <>
              {trigger.kind === 'page_edited' && (
                <p className="text-xs text-faint">
                  Starts when you haven’t changed the page for five minutes.
                </p>
              )}
              {trigger.kind === 'record_added' && (
                <p className="text-xs text-faint">
                  Starts two minutes after you add a row, so you can fill it in. Imported rows don’t
                  count.
                </p>
              )}
              {conditions.map((condition, n) => (
                <div key={n} className="flex items-center gap-2">
                  <Select
                    boxed
                    aria-label={`Condition ${n + 1}`}
                    value={condition.field}
                    onChange={(e) =>
                      setCondition(n, {
                        field: e.target.value as Condition['field'],
                        value: places(trigger.kind, e.target.value)[0]?.id ?? '',
                      })
                    }
                  >
                    <option value="text">only if it mentions</option>
                    {fits(trigger.kind, 'tag') && <option value="tag">only with the tag</option>}
                    {(places(trigger.kind, 'project').length > 0 ||
                      condition.field === 'project') && (
                      <option value="project">only in the project</option>
                    )}
                    {(places(trigger.kind, 'database').length > 0 ||
                      condition.field === 'database') && (
                      <option value="database">only in the database</option>
                    )}
                  </Select>
                  {condition.field === 'project' || condition.field === 'database' ? (
                    <Select
                      boxed
                      aria-label={`Place of condition ${n + 1}`}
                      value={condition.value}
                      onChange={(e) => setCondition(n, { ...condition, value: e.target.value })}
                    >
                      {(condition.field === 'project' ? projects : databases).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <input
                      required
                      maxLength={200}
                      aria-label={`Value of condition ${n + 1}`}
                      value={condition.value}
                      onChange={(e) => setCondition(n, { ...condition, value: e.target.value })}
                      className={cx(inputClass, 'min-w-0 flex-1')}
                    />
                  )}
                  <IconButton
                    icon={X}
                    label="Remove this condition"
                    onClick={() => set({ conditions: conditions.filter((_, i) => i !== n) })}
                  />
                </div>
              ))}
              {conditions.length < 5 && (
                <Button
                  onClick={() => set({ conditions: [...conditions, { field: 'text', value: '' }] })}
                >
                  <Plus size={13} /> Add a condition
                </Button>
              )}
            </>
          )}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="mb-1 font-medium">Do</legend>
          {actions.map((action, n) => (
            <div key={n} className="space-y-2 rounded-lg p-3 shadow-lift">
              <div className="flex items-center gap-2">
                <Select
                  boxed
                  aria-label={`Action ${n + 1}`}
                  value={action.kind}
                  onChange={(e) => setAction(n, blankAction(e.target.value as Action['kind']))}
                >
                  {Object.entries(DOES).map(([kind, text]) => (
                    <option key={kind} value={kind}>
                      {text}
                    </option>
                  ))}
                </Select>
                {action.kind === 'agent' && (
                  <Select
                    boxed
                    aria-label={`Agent of action ${n + 1}`}
                    value={action.agent_id}
                    onChange={(e) => setAction(n, { ...action, agent_id: e.target.value })}
                  >
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </Select>
                )}
                {action.kind === 'task' && (
                  <Select
                    boxed
                    aria-label={`Due date of action ${n + 1}`}
                    value={action.due_in_days ?? ''}
                    onChange={(e) =>
                      setAction(n, {
                        ...action,
                        due_in_days: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                  >
                    <option value="">no due date</option>
                    <option value={0}>due that day</option>
                    {[
                      ...new Set([
                        1,
                        2,
                        3,
                        7,
                        14,
                        ...(action.due_in_days ? [action.due_in_days] : []),
                      ]),
                    ].map((d) => (
                      <option key={d} value={d}>
                        due {d === 1 ? 'a day' : `${d} days`} later
                      </option>
                    ))}
                  </Select>
                )}
                <span className="flex-1" />
                {actions.length > 1 && (
                  <IconButton
                    icon={X}
                    label="Remove this action"
                    onClick={() => set({ actions: actions.filter((_, i) => i !== n) })}
                  />
                )}
              </div>
              {(action.kind === 'task' || action.kind === 'page') && (
                <input
                  required
                  maxLength={500}
                  aria-label={`Title of action ${n + 1}`}
                  placeholder="Title"
                  value={action.title}
                  onChange={(e) => setAction(n, { ...action, title: e.target.value })}
                  className={cx(inputClass, 'w-full')}
                />
              )}
              {action.kind === 'agent' && (
                <textarea
                  rows={2}
                  maxLength={4000}
                  aria-label={`Task of action ${n + 1}`}
                  placeholder="What should it do? Some agents need no words."
                  value={action.task}
                  onChange={(e) => setAction(n, { ...action, task: e.target.value })}
                  className={cx(inputClass, 'field-sizing-content h-auto w-full py-1.5')}
                />
              )}
              {action.kind === 'page' && (
                <textarea
                  rows={2}
                  aria-label={`Text of action ${n + 1}`}
                  placeholder="Text, in Markdown (optional)"
                  value={action.text}
                  onChange={(e) => setAction(n, { ...action, text: e.target.value })}
                  className={cx(inputClass, 'field-sizing-content h-auto w-full py-1.5')}
                />
              )}
            </div>
          ))}
          {actions.length < 5 && (
            <Button onClick={() => set({ actions: [...actions, blankAction('task')] })}>
              <Plus size={13} /> Then do another thing
            </Button>
          )}
          <p className="text-xs text-faint">
            {'{date}'} becomes the day it runs
            {trigger.kind !== 'schedule' && `, and {title} the title of what started it`}.
          </p>
        </fieldset>

        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            disabled={save.isPending || !form.name.trim()}
            onClick={(e) => {
              if (e.currentTarget.form?.reportValidity()) submit(false)
            }}
          >
            Save, switched off
          </Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            {id && form.enabled ? 'Save' : 'Save and switch on'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
