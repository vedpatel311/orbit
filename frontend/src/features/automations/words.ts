import type { Action, Agent, Automation, AutomationInput, Project, Trigger } from '@/types'
import { fromIso, repeatLabel } from '@/utils/dates'

export const STARTS: Record<Trigger['kind'], string> = {
  schedule: 'At a set time',
  page_edited: 'A page was edited',
  task_created: 'A task was added',
  task_completed: 'A task was completed',
  inbox_added: 'Something was put in the inbox',
  file_added: 'A file was added',
  record_added: 'A row was added to a database',
}

export const DOES: Record<Action['kind'], string> = {
  agent: 'Run an agent',
  task: 'Add a task',
  page: 'Make a page',
  backup: 'Back up Orbit',
}

/** How often something can be set to happen. */
export const REPEAT_CHOICES = [
  'FREQ=DAILY',
  'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  ...['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'].map((d) => `FREQ=WEEKLY;BYDAY=${d}`),
  'FREQ=MONTHLY;BYMONTHDAY=1',
]

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

/** A repeat rule in words: "every Friday". */
export function repeatWords(rule: string | null, from?: string | null) {
  if (!rule) {
    const day = from && fromIso(from)
    return day ? `once, on ${day.toLocaleDateString(undefined, { dateStyle: 'medium' })}` : 'once'
  }
  const date = /^FREQ=MONTHLY;BYMONTHDAY=(\d+)$/.exec(rule)?.[1]
  if (date) return `every month on day ${date}`
  return lower(repeatLabel(rule))
}

/** The whole automation in one sentence. */
export function sentence(
  { trigger, conditions, actions }: AutomationInput | Automation,
  agents: Agent[],
  projects: Project[],
  databases: { id: string; name: string }[] = [],
) {
  const when =
    trigger.kind === 'schedule'
      ? `${repeatWords(trigger.repeat, trigger.from)} at ${trigger.time}`
      : `when ${lower(STARTS[trigger.kind])}`
  const only = conditions.map(({ field, value }) => {
    if (field === 'tag') return `tagged #${value.replace(/^#/, '')}`
    if (field === 'text') return `mentioning “${value}”`
    if (field === 'database')
      return `in ${databases.find((d) => d.id === value)?.name ?? 'a database that is gone'}`
    return `in ${projects.find((p) => p.id === value)?.name ?? 'a project that is gone'}`
  })
  const does = actions.map((action) => {
    if (action.kind === 'agent')
      return `run ${agents.find((a) => a.id === action.agent_id)?.name ?? 'an agent that is gone'}`
    if (action.kind === 'task') return `add the task “${action.title}”`
    if (action.kind === 'page') return `make the page “${action.title}”`
    return 'back up Orbit'
  })
  const text = `${when}${only.length ? ` (${only.join(', ')})` : ''}, ${does.join(', then ')}.`
  return text.charAt(0).toUpperCase() + text.slice(1)
}
