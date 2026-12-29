import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { inputClass, Select } from '@/components/fields'
import { Button } from '@/components/ui'
import { useAiStatus } from '@/features/assistant/useAi'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { AiSettings, AiStatus } from '@/types'
import { cx, formatBytes } from '@/utils'

import { Learned } from './Learned'
import { Choice, Row, Section } from './parts'

const SUGGESTED = 'qwen3.5:4b'

export function AiSection() {
  const status = useAiStatus()
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const update = useMutation({
    mutationFn: api.updateAi,
    onSettled: () => client.invalidateQueries({ queryKey: ['ai-status'] }),
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  if (!status.data) return null
  const { settings, models, ready, problem } = status.data
  const set = (change: Partial<AiSettings>) => update.mutate(change)
  const running = models.length > 0 || ready
  return (
    <Section title="AI">
      <p className="mb-2 text-[13px] text-soft">
        Models run on this computer, and your notes never leave it. Everything else in Orbit works
        with this turned off.
      </p>
      <Row label="Use a local model" hint="For the assistant.">
        <Choice
          label="Use a local model"
          value={settings.enabled ? 'on' : 'off'}
          options={{ on: 'On', off: 'Off' }}
          onChange={(v) => set({ enabled: v === 'on' })}
        />
      </Row>
      {settings.enabled && (
        <>
          <p role="status" className="flex items-center gap-2 py-1.5 text-[13px]">
            <span className={cx('size-2 rounded-full', ready ? 'bg-accent' : 'bg-warn')} />
            {ready ? `Ready with ${settings.model}` : problem}
          </p>
          <Row
            label="Server"
            hint="Ollama, or another on this computer that speaks OpenAI’s format."
          >
            <span className="flex items-center gap-2">
              <Select
                aria-label="Kind of server"
                value={settings.provider}
                onChange={(e) =>
                  set({
                    provider: e.target.value as AiSettings['provider'],
                    base_url:
                      e.target.value === 'ollama'
                        ? 'http://127.0.0.1:11434'
                        : 'http://127.0.0.1:1234',
                  })
                }
              >
                <option value="ollama">Ollama</option>
                <option value="openai">OpenAI format</option>
              </Select>
              <Field
                key={settings.base_url}
                label="Server address"
                value={settings.base_url}
                onSave={(base_url) => set({ base_url })}
                className="w-52"
              />
            </span>
          </Row>
          {models.length > 0 && (
            <Row label="Model">
              <Select
                aria-label="Model"
                value={settings.model}
                onChange={(e) => set({ model: e.target.value })}
              >
                {!models.some((m) => m.name === settings.model) && (
                  <option value={settings.model}>{settings.model} (not installed)</option>
                )}
                {models.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name}
                    {m.size ? `, ${formatBytes(m.size)}` : ''}
                  </option>
                ))}
              </Select>
            </Row>
          )}
          {!running && settings.provider === 'ollama' && (
            <p className="py-1 text-[13px] text-soft">
              Get Ollama from ollama.com, open it, and come back here to download a model.
            </p>
          )}
          {settings.provider === 'ollama' && !ready && problem?.includes('installed') && (
            <PullModel name={settings.model || SUGGESTED} />
          )}
          <details className="py-1 text-[13px]">
            <summary className="text-faint hover:text-ink">More</summary>
            <NumberRow
              label="Context"
              hint="Tokens the model may read at once. More needs more memory."
              value={settings.context_tokens}
              onSave={(context_tokens) => set({ context_tokens })}
            />
            <NumberRow
              label="Longest answer"
              hint="Tokens."
              value={settings.max_tokens}
              onSave={(max_tokens) => set({ max_tokens })}
            />
            <NumberRow
              label="Temperature"
              hint="0 is the most predictable."
              value={settings.temperature}
              onSave={(temperature) => set({ temperature })}
            />
            <NumberRow
              label="Give up after"
              hint="Seconds without an answer."
              value={settings.timeout_seconds}
              onSave={(timeout_seconds) => set({ timeout_seconds })}
            />
          </details>
        </>
      )}
      <Row label="Search by meaning" hint={searchHint(status.data)}>
        {status.data.search_model === 'ready' ? (
          <Choice
            label="Search by meaning"
            value={settings.semantic_search ? 'on' : 'off'}
            options={{ on: 'On', off: 'Off' }}
            onChange={(v) => set({ semantic_search: v === 'on' })}
          />
        ) : (
          (status.data.search_model === 'missing' || status.data.search_model === 'failed') && (
            <Button
              onClick={() =>
                api
                  .downloadSearchModel()
                  .then(() => client.invalidateQueries({ queryKey: ['ai-status'] }))
                  .catch((e: Error) => toast(e.message, { tone: 'error' }))
              }
            >
              Download, 90 MB
            </Button>
          )
        )}
      </Row>
      {status.data.search_model === 'ready' && settings.semantic_search && (
        <Row label="Suggest tags and related pages" hint="Shown on a page, for you to accept.">
          <Choice
            label="Suggest tags and related pages"
            value={settings.suggest_connections ? 'on' : 'off'}
            options={{ on: 'On', off: 'Off' }}
            onChange={(v) => set({ suggest_connections: v === 'on' })}
          />
        </Row>
      )}
      {status.data.search_model === 'ready' &&
        settings.semantic_search &&
        settings.suggest_connections && <Learned />}
    </Section>
  )
}

function searchHint({ search_model, settings, passages, waiting }: AiStatus) {
  if (search_model === 'not_installed')
    return 'Not installed. Run ./scripts/setup.sh --ai, then restart Orbit. It needs about 1 GB.'
  if (search_model === 'missing')
    return 'Finds notes that say the same thing in other words. Needs a small model from huggingface.co.'
  if (search_model === 'downloading') return 'Downloading the search model…'
  if (search_model === 'failed')
    return 'The download didn’t work. Check your connection and try again.'
  if (!settings.semantic_search) return 'Off. Search matches words only.'
  if (waiting)
    return `Reading your workspace, ${waiting} ${waiting === 1 ? 'item' : 'items'} to go.`
  return `Up to date, with ${passages} ${passages === 1 ? 'passage' : 'passages'}.`
}

function PullModel({ name }: { name: string }) {
  const client = useQueryClient()
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pull = async () => {
    setProgress('Starting…')
    setError(null)
    try {
      for await (const step of api.pullModel(name)) {
        if (step.type === 'error') throw new Error(step.message)
        setProgress(
          step.total && step.completed
            ? `${Math.floor((step.completed / step.total) * 100)}% of ${formatBytes(step.total)}`
            : 'Working…',
        )
      }
      await client.invalidateQueries({ queryKey: ['ai-status'] })
    } catch (e) {
      setError((e as Error).message)
    }
    setProgress(null)
  }
  return (
    <div className="flex items-center gap-3 py-1.5 text-[13px]">
      <Button disabled={!!progress} onClick={() => void pull()}>
        Download {name}
      </Button>
      <span className={error ? 'text-danger' : 'text-faint'}>
        {error ?? progress ?? (name === SUGGESTED ? 'About 4 GB, through Ollama.' : '')}
      </span>
    </div>
  )
}

function Field({
  label,
  value,
  onSave,
  className,
  type = 'text',
}: {
  label: string
  value: string
  onSave: (value: string) => void
  className?: string
  type?: 'text' | 'number'
}) {
  return (
    <input
      aria-label={label}
      type={type}
      step="any"
      defaultValue={value}
      onBlur={(e) => e.target.value.trim() && e.target.value !== value && onSave(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className={cx(inputClass, className)}
    />
  )
}

function NumberRow({
  label,
  hint,
  value,
  onSave,
}: {
  label: string
  hint: string
  value: number
  onSave: (value: number) => void
}) {
  return (
    <Row label={label} hint={hint}>
      <Field
        key={value}
        type="number"
        label={label}
        value={String(value)}
        onSave={(v) => onSave(Number(v))}
        className="w-24"
      />
    </Row>
  )
}
