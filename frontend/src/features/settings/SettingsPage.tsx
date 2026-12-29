import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { Button, Empty, Problem } from '@/components/ui'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Preferences } from '@/types'
import { cx, formatBytes } from '@/utils'

import { usePreferences, useUpdatePreferences } from './usePreferences'

export function SettingsPage() {
  const preferences = usePreferences()
  const health = useQuery({ queryKey: ['health'], queryFn: api.health })
  return (
    <>
      <TopBar current="Settings" />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-8 py-12">
          <h1 className="font-serif text-3xl font-semibold tracking-tight">Settings</h1>
          {preferences.error && (
            <Problem error={preferences.error} retry={() => preferences.refetch()} />
          )}
          {preferences.data && <General preferences={preferences.data} />}
          <Backups />
          <Section title="Privacy">
            <p className="text-[13px] leading-relaxed text-soft">
              Orbit runs entirely on this Mac. It only accepts connections from this computer, sends
              no usage data, and makes no requests to the internet.
            </p>
            {health.data && (
              <p className="mt-2 text-[13px] text-soft">
                Your data is stored in{' '}
                <code className="rounded bg-hover px-1 py-0.5 font-mono text-xs break-all">
                  {health.data.data_dir}
                </code>
              </p>
            )}
          </Section>
          <p className="mt-10 text-xs text-faint">Orbit {health.data?.version}</p>
        </div>
      </div>
    </>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="mb-3 border-b border-line pb-2 text-[15px] font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function General({ preferences }: { preferences: Preferences }) {
  const update = useUpdatePreferences()
  const [name, setName] = useState(preferences.display_name)
  return (
    <Section title="General">
      <Row label="Your name" hint="Used in the greeting on Home." htmlFor="name">
        <input
          id="name"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          onBlur={() =>
            name.trim() !== preferences.display_name && update.mutate({ display_name: name.trim() })
          }
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="h-8 w-52 rounded-md border border-line bg-bg px-2.5 text-[13px] outline-none focus:border-accent"
        />
      </Row>
      <Row label="Theme">
        <Choice
          label="Theme"
          value={preferences.theme}
          options={{ system: 'System', light: 'Light', dark: 'Dark' }}
          onChange={(theme) => update.mutate({ theme })}
        />
      </Row>
      <Row label="Week starts on">
        <Choice
          label="Week starts on"
          value={preferences.week_start}
          options={{ monday: 'Monday', sunday: 'Sunday' }}
          onChange={(week_start) => update.mutate({ week_start })}
        />
      </Row>
      <Row label="Page width">
        <Choice
          label="Page width"
          value={preferences.editor_width}
          options={{ normal: 'Normal', wide: 'Wide' }}
          onChange={(editor_width) => update.mutate({ editor_width })}
        />
      </Row>
    </Section>
  )
}

function Row({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string
  hint?: string
  htmlFor?: string
  children: ReactNode
}) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-6 py-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-medium">
        {label}
        {hint && <span className="block font-normal text-faint">{hint}</span>}
      </label>
      {children}
    </div>
  )
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: Record<T, string>
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-md bg-hover p-0.5">
      {(Object.entries(options) as [T, string][]).map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={cx(
            'h-7 rounded-[5px] px-3 text-[13px] transition-colors',
            value === key ? 'bg-raised font-medium shadow-sm' : 'text-soft hover:text-ink',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

function Backups() {
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const list = useQuery({ queryKey: ['backups'], queryFn: api.backups })
  const create = useMutation({
    mutationFn: api.createBackup,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['backups'] })
      toast('Backup saved and verified')
    },
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  return (
    <Section title="Backups">
      <div className="flex items-center gap-6">
        <p className="flex-1 text-[13px] text-soft">
          A backup holds every page, version, task, project, event and uploaded file. To restore
          one, stop Orbit and run{' '}
          <code className="rounded bg-hover px-1 py-0.5 font-mono text-xs">scripts/restore.sh</code>
          .
        </p>
        <Button variant="primary" disabled={create.isPending} onClick={() => create.mutate()}>
          {create.isPending ? 'Backing up…' : 'Back up now'}
        </Button>
      </div>
      {list.data?.length === 0 && <Empty title="No backups yet" />}
      <ul className="mt-3">
        {list.data?.slice(0, 10).map((b) => (
          <li key={b.name} className="flex h-9 items-center gap-4 text-[13px]">
            <span className="flex-1">
              {new Date(b.created_at).toLocaleString(undefined, {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
              {b.name.includes('before-upgrade') && (
                <span className="text-faint"> before an upgrade</span>
              )}
            </span>
            <span className="text-faint">{formatBytes(b.size)}</span>
            <a
              href={`/api/v1/backups/${b.name}/download`}
              download
              aria-label="Download this backup"
              className="rounded-md p-1.5 text-faint hover:bg-hover hover:text-ink"
            >
              <Download size={15} />
            </a>
          </li>
        ))}
      </ul>
    </Section>
  )
}
