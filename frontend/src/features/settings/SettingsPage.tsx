import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useState } from 'react'

import { Button, Empty, Problem } from '@/components/ui'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Preferences } from '@/types'
import { formatBytes } from '@/utils'

import { AiSection } from './AiSection'
import { Choice, Row, Section } from './parts'
import { usePreferences, useUpdatePreferences } from './usePreferences'

export function SettingsPage() {
  const preferences = usePreferences()
  const health = useQuery({ queryKey: ['health'], queryFn: api.health })
  return (
    <>
      <TopBar current="Settings" heading />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-8 py-7">
          {preferences.error && (
            <Problem error={preferences.error} retry={() => preferences.refetch()} />
          )}
          {preferences.data && <General preferences={preferences.data} />}
          <AiSection />
          <Backups />
          <Section title="Privacy">
            <p className="text-[13px] leading-relaxed text-soft">
              Orbit runs entirely on this computer, accepts connections only from it, and sends no
              usage data. It uses the internet only when you ask it to download a model, or when an
              agent opens a link that you wrote yourself.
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

function Backups() {
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const list = useQuery({ queryKey: ['backups'], queryFn: api.backups })
  const schedule = useQuery({ queryKey: ['backup-schedule'], queryFn: api.backupSchedule })
  const every = usePreferences().data?.backup_every
  const update = useUpdatePreferences()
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
      {every && (
        <Row
          label="Back up by itself"
          hint="While Orbit runs. Keeps the last 7, then one a week for 4 weeks."
        >
          <Choice
            label="Back up by itself"
            value={every}
            options={{ off: 'Off', daily: 'Daily', weekly: 'Weekly' }}
            onChange={(backup_every) => update.mutate({ backup_every })}
          />
        </Row>
      )}
      {every !== 'off' && schedule.data?.problem && (
        <p role="status" className="text-[13px] text-warn">
          The last backup didn’t work. {schedule.data.problem} Orbit tries again every hour.
        </p>
      )}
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
