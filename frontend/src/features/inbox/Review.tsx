import { ExternalLink, Globe, Plus, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { inputClass, Select, Tabs } from '@/components/fields'
import { Button } from '@/components/ui'
import { useProjects } from '@/features/tasks/useTasks'
import { fileUrl } from '@/services/api'
import type { InboxChoice, InboxItem } from '@/types'
import { cx, formatBytes } from '@/utils'

import { useInboxActions } from './useInbox'

type Row = { title: string; due_date: string | null; wanted: boolean }

/** The suggestion, open to change. Nothing exists until the user files it. */
export function Review({ item }: { item: InboxItem }) {
  const found = item.suggestion
  const { data: projects = [] } = useProjects()
  const { change, file, archive } = useInboxActions()
  const [kind, setKind] = useState<InboxChoice['kind']>(found?.kind ?? 'page')
  const [title, setTitle] = useState(found?.title || item.title)
  const [summary, setSummary] = useState(found?.summary ?? '')
  const [projectId, setProjectId] = useState(found?.project_id ?? '')
  const [due, setDue] = useState(found?.due_date ?? '')
  const [tags, setTags] = useState(found?.tags ?? [])
  const [rows, setRows] = useState<Row[]>(
    (found?.tasks ?? []).map((task) => ({ ...task, wanted: true })),
  )
  const setRow = (at: number, values: Partial<Row>) =>
    setRows(rows.map((row, i) => (i === at ? { ...row, ...values } : row)))

  const wanted = rows.filter((row) => row.wanted && row.title.trim())
  const count = wanted.length + (kind === 'task' ? 1 : 0)
  const tasks = `${count} ${count === 1 ? 'task' : 'tasks'}`
  const label =
    kind !== 'page' ? `Create ${tasks}` : count ? `Create page and ${tasks}` : 'Create page'
  const ready = kind === 'tasks' ? count > 0 : !!title.trim()
  const busy = file.isPending || change.isPending

  return (
    <form
      className="border-t border-line px-4 pt-4 pb-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready || busy) return
        file.mutate({
          item,
          choice: {
            kind,
            title,
            summary,
            project_id: projectId || null,
            due_date: (kind === 'task' && due) || null,
            tags: kind === 'task' ? tags : [],
            tasks: wanted.map(({ title, due_date }) => ({ title, due_date })),
          },
        })
      }}
    >
      <Material item={item} />
      {item.kind === 'link' && !item.text && (
        <div className="mb-4 flex items-center gap-3 text-[13px]">
          <Button
            disabled={busy}
            onClick={() => change.mutate({ id: item.id, action: 'open-link' })}
          >
            <Globe size={14} /> {change.isPending ? 'Reading the page…' : 'Read this page'}
          </Button>
          <span className="text-faint">Uses the internet, once.</span>
        </div>
      )}
      {item.problem && <p className="mb-4 text-[13px] text-warn">{item.problem}</p>}

      <Tabs
        label="File as"
        value={kind}
        options={{ page: 'Page', task: 'Task', tasks: 'Only the tasks' }}
        onChange={setKind}
      />
      <div className="mt-3 grid grid-cols-[5.5rem_1fr] items-center gap-x-3 gap-y-2.5 text-[13px]">
        {kind !== 'tasks' && (
          <Field label="Title">
            <input
              aria-label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={cx(inputClass, 'w-full')}
            />
          </Field>
        )}
        {kind !== 'tasks' && (summary || found?.summary) && (
          <Field label="Summary" top>
            <textarea
              aria-label="Summary"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className={cx(inputClass, 'field-sizing-content h-auto w-full resize-none py-1.5')}
            />
          </Field>
        )}
        <Field label="Project">
          <Select
            aria-label="Project"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            <option value="">No project</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </Select>
        </Field>
        {kind === 'task' && (
          <Field label="Due">
            <input
              type="date"
              aria-label="Due date"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              className={inputClass}
            />
          </Field>
        )}
        {kind === 'task' && tags.length > 0 && (
          <Field label="Tags">
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  aria-label={`Remove tag ${tag}`}
                  onClick={() => setTags(tags.filter((t) => t !== tag))}
                  className="flex items-center gap-1 rounded bg-hover px-1.5 py-0.5 text-soft hover:text-ink"
                >
                  {tag} <X size={12} />
                </button>
              ))}
            </div>
          </Field>
        )}
        <Field label={kind === 'task' ? 'More tasks' : 'Tasks'} top>
          <div className="space-y-1.5">
            {rows.map((row, i) => (
              <div key={i} className="flex items-center gap-2 max-sm:flex-wrap">
                <input
                  type="checkbox"
                  aria-label={`Create ${row.title || 'this task'}`}
                  checked={row.wanted}
                  onChange={(e) => setRow(i, { wanted: e.target.checked })}
                  className="size-4 accent-accent"
                />
                <input
                  aria-label={`Task ${i + 1}`}
                  value={row.title}
                  onChange={(e) => setRow(i, { title: e.target.value })}
                  className={cx(
                    inputClass,
                    'min-w-0 flex-1 max-sm:basis-3/4',
                    !row.wanted && 'opacity-50',
                  )}
                />
                <input
                  type="date"
                  aria-label={`Due date of task ${i + 1}`}
                  value={row.due_date ?? ''}
                  onChange={(e) => setRow(i, { due_date: e.target.value || null })}
                  className={cx(inputClass, 'max-sm:ml-6', !row.wanted && 'opacity-50')}
                />
              </div>
            ))}
            <button
              type="button"
              onClick={() => setRows([...rows, { title: '', due_date: null, wanted: true }])}
              className="flex h-8 items-center gap-1.5 text-faint hover:text-ink"
            >
              <Plus size={14} /> Add a task
            </button>
          </div>
        </Field>
        {!!found?.related.length && (
          <Field label="Related">
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {found.related.map((page) => (
                <Link
                  key={page.id}
                  to={`/pages/${page.id}`}
                  className="underline decoration-line underline-offset-3 hover:decoration-current"
                >
                  {page.title}
                </Link>
              ))}
            </div>
          </Field>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" disabled={!ready || busy}>
          {label}
        </Button>
        <Button disabled={busy} onClick={() => archive(item.id)}>
          Archive
        </Button>
        <span className="ml-auto text-xs text-faint">
          {found?.by === 'model'
            ? 'Suggested by the local model. Check it before you accept.'
            : 'Filled in without AI.'}
        </span>
      </div>
    </form>
  )
}

function Field({ label, top, children }: { label: string; top?: boolean; children: ReactNode }) {
  return (
    <>
      <span className={cx('text-faint', top && 'self-start pt-1.5')}>{label}</span>
      <div className="min-w-0">{children}</div>
    </>
  )
}

/** What came in, as it came in. */
function Material({ item }: { item: InboxItem }) {
  const { file } = item
  const text = item.kind === 'text' ? item.original : item.text
  const plain = item.kind === 'text' && text.trim() === item.title
  return (
    <div className="mb-4 space-y-3 empty:hidden">
      {item.kind === 'link' && (
        <a
          href={item.original}
          target="_blank"
          rel="noreferrer noopener"
          className="flex items-center gap-1.5 text-[13px] break-all text-soft hover:text-ink"
        >
          <ExternalLink size={14} className="shrink-0" /> {item.original}
        </a>
      )}
      {file && (
        <a
          href={fileUrl(file.id)}
          target="_blank"
          rel="noreferrer"
          className="block text-[13px] text-soft hover:text-ink"
        >
          {file.mime.startsWith('image/') && file.mime !== 'image/svg+xml' ? (
            <img
              src={fileUrl(file.id)}
              alt={file.name}
              className="max-h-60 rounded-md border border-line"
            />
          ) : (
            `Open ${file.name} (${formatBytes(file.size)})`
          )}
        </a>
      )}
      {text && !plain && (
        <div
          tabIndex={0}
          role="region"
          aria-label="Contents"
          className="max-h-44 overflow-y-auto rounded-md bg-side px-3 py-2 text-[13px] break-words whitespace-pre-wrap text-soft"
        >
          {text}
          {item.kind !== 'text' && item.text_length > text.length && '…'}
        </div>
      )}
    </div>
  )
}
