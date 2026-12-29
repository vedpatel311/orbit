import { useState } from 'react'

import { Select } from '@/components/fields'
import { Dialog } from '@/components/ui'

import { StartForm } from './AgentsPage'
import { useAgents } from './useAgents'

/** Gives a page to an agent. */
export function PageAgentDialog({ page, onClose }: { page: string; onClose: () => void }) {
  // Agents with a layout of their own to follow have no use for a page.
  const agents = (useAgents().data ?? []).filter((a) => !a.begin_with.length)
  const [picked, setPicked] = useState<string | null>(null)
  const agent =
    agents.find((a) => a.id === picked) ??
    agents.find((a) => a.tools.join() === 'read_page') ??
    agents[0]
  return (
    <Dialog
      open
      onClose={onClose}
      title="Give this page to an agent"
      description={agent?.description}
    >
      <div className="mb-3 text-[13px]">
        <Select
          aria-label="Agent"
          value={agent?.id ?? ''}
          onChange={(e) => setPicked(e.target.value)}
        >
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="-mx-4 -mb-4">
        {agent && <StartForm key={agent.id} agent={agent} page={page} />}
      </div>
    </Dialog>
  )
}
