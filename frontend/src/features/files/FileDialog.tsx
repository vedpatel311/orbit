import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Table2, Trash2, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router'

import { inputClass, Select, TextArea } from '@/components/fields'
import { Button, Dialog, IconButton, Problem } from '@/components/ui'
import { usePages } from '@/features/pages/usePages'
import { useProjects } from '@/features/tasks/useTasks'
import { api, fileUrl } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { FileDetail, FilePlace } from '@/types'
import { cx, formatBytes, pageTitle } from '@/utils'

import { FileIcon, isPicture } from './FileIcon'
import { useFileActions } from './useFiles'

const PLACES = { page: '/pages/', project: '/projects/', canvas: '/canvas/', inbox: '/inbox' }
const placeOf = ({ kind, id }: FilePlace) => PLACES[kind] + (kind === 'inbox' ? '' : id)

export function FileDialog({
  id,
  folders,
  onClose,
}: {
  id: string
  folders: string[]
  onClose: () => void
}) {
  const { data, error, refetch } = useQuery({
    queryKey: ['file', id],
    queryFn: () => api.file(id),
    refetchInterval: ({ state }) => (state.data?.text_state === 'waiting' ? 1500 : false),
  })
  return (
    <Dialog open wide title={data?.name ?? 'File'} onClose={onClose}>
      {error && <Problem error={error} retry={() => void refetch()} />}
      {data && <Details file={data} folders={folders} onClose={onClose} />}
    </Dialog>
  )
}

function Details({
  file,
  folders,
  onClose,
}: {
  file: FileDetail
  folders: string[]
  onClose: () => void
}) {
  const { update, remove } = useFileActions()
  const client = useQueryClient()
  const navigate = useNavigate()
  const toast = useUi((s) => s.toast)
  const pages = usePages().data ?? []
  const projects = useProjects().data ?? []
  const toDatabase = useMutation({
    mutationFn: async () => {
      const data = await (await fetch(fileUrl(file.id))).blob()
      return api.importDatabase(new File([data], file.name))
    },
    onSuccess: (made) => {
      void client.invalidateQueries({ queryKey: ['databases'] })
      void navigate(`/databases/${made.id}`)
    },
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  const setLinks = (links: { kind: 'page' | 'project'; id: string }[]) =>
    update.mutate({ id: file.id, links: links.map(({ kind, id }) => ({ kind, id })) })
  const links = file.links as (FilePlace & { kind: 'page' | 'project' })[]
  const free = (kind: string, id: string) => !links.some((k) => k.kind === kind && k.id === id)
  return (
    <div className="grid gap-5 md:grid-cols-[1fr_240px]">
      <div className="min-w-0">
        <Preview file={file} />
      </div>
      <div className="space-y-4 text-[13px]">
        <div>
          <h3 className="mb-1 text-xs font-medium text-faint">Name</h3>
          <TextArea
            singleLine
            label="File name"
            value={file.name}
            onSave={(name) => name.trim() && update.mutate({ id: file.id, name })}
            className="font-medium"
          />
          <p className="mt-1 text-xs text-faint">
            {formatBytes(file.size)}, added {new Date(file.created_at).toLocaleDateString()}
          </p>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-faint">Folder</span>
          <input
            list="orbit-folders"
            maxLength={100}
            placeholder="None"
            defaultValue={file.folder}
            onBlur={(e) =>
              e.target.value.trim() !== file.folder &&
              update.mutate({ id: file.id, folder: e.target.value })
            }
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className={cx(inputClass, 'w-full')}
          />
          <datalist id="orbit-folders">
            {folders.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </label>
        <div>
          <h3 className="mb-1 text-xs font-medium text-faint">Belongs to</h3>
          <ul>
            {links.map((k) => (
              <li key={k.id} className="flex items-center">
                <Link to={placeOf(k)} className="min-w-0 flex-1 truncate py-1 hover:underline">
                  {k.title}
                </Link>
                <IconButton
                  icon={X}
                  label={`Take away from ${k.title}`}
                  onClick={() => setLinks(links.filter((o) => o !== k))}
                />
              </li>
            ))}
          </ul>
          <Select
            boxed
            className="w-full"
            aria-label="Put with a page or project"
            value=""
            onChange={(e) => {
              const [kind, id] = e.target.value.split(':') as ['page' | 'project', string]
              if (id) setLinks([...links, { kind, id }])
            }}
          >
            <option value="">Add a page or project…</option>
            <optgroup label="Projects">
              {projects
                .filter((p) => free('project', p.id))
                .map((p) => (
                  <option key={p.id} value={`project:${p.id}`}>
                    {p.name}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Pages">
              {pages
                .filter((p) => free('page', p.id))
                .map((p) => (
                  <option key={p.id} value={`page:${p.id}`}>
                    {pageTitle(p)}
                  </option>
                ))}
            </optgroup>
          </Select>
        </div>
        {file.used_in.length > 0 && (
          <div>
            <h3 className="mb-1 text-xs font-medium text-faint">Shown in</h3>
            <ul>
              {file.used_in.map((p) => (
                <li key={p.id} className="truncate py-0.5">
                  <Link to={placeOf(p)} className="hover:underline">
                    {p.title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <a
            href={`${fileUrl(file.id)}?download=true`}
            download
            className="inline-flex h-7.5 items-center gap-1.5 rounded-md bg-raised px-2.5 font-medium shadow-lift hover:bg-hover"
          >
            <Download size={14} /> Download
          </a>
          {file.mime === 'text/csv' && (
            <Button disabled={toDatabase.isPending} onClick={() => toDatabase.mutate()}>
              <Table2 size={14} /> Make a database
            </Button>
          )}
          <Button
            variant="danger"
            disabled={remove.isPending}
            onClick={() => remove.mutate(file.id, { onSuccess: onClose })}
          >
            <Trash2 size={14} /> Move to trash
          </Button>
        </div>
      </div>
    </div>
  )
}

function Preview({ file }: { file: FileDetail }) {
  const url = fileUrl(file.id)
  if (isPicture(file.mime))
    return <img src={url} alt={file.name} className="max-h-[60vh] rounded-lg object-contain" />
  if (file.mime === 'application/pdf')
    return (
      <>
        <iframe
          // Without the strip of page pictures, there is room to read.
          src={`${url}#navpanes=0`}
          title={file.name}
          className="h-[58vh] w-full rounded-lg border border-line bg-white"
        />
        <Note file={file} />
      </>
    )
  if (file.mime.startsWith('video/'))
    return <video src={url} controls className="max-h-[60vh] w-full rounded-lg" />
  if (file.mime.startsWith('audio/')) return <audio src={url} controls className="w-full" />
  if (file.text_state === 'read' && file.text) {
    const table = file.mime === 'text/csv' || file.mime.includes('sheet')
    return (
      <div className="max-h-[60vh] overflow-auto rounded-lg border border-line p-4 text-[13px] leading-5">
        {table ? (
          <Rows text={file.text} />
        ) : (
          <p className="break-words whitespace-pre-wrap">{file.text}</p>
        )}
      </div>
    )
  }
  return (
    <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-lg bg-hover p-6 text-center text-[13px] text-soft">
      <FileIcon mime={file.mime} size={26} />
      {file.text_state === 'waiting'
        ? 'Reading it…'
        : (file.problem ?? 'There is no preview for this kind of file.')}
    </div>
  )
}

const Note = ({ file }: { file: FileDetail }) =>
  file.problem ? <p className="mt-2 text-xs text-warn">{file.problem}</p> : null

/** Tables are stored as text: Markdown for CSV, tabs for Excel. */
function Rows({ text }: { text: string }) {
  const rows = text
    .split('\n')
    .filter((line) => line.trim() && !/^\|( --- \|)+$/.test(line))
    .slice(0, 200)
  return (
    <table className="border-collapse">
      <tbody>
        {rows.map((line, n) => {
          const isRow = line.startsWith('| ')
          const cells = isRow
            ? line
                .slice(2, -2)
                .split(/ (?<!\\)\| /)
                .map((c) => c.replaceAll('\\|', '|'))
            : line.split('\t')
          return (
            <tr key={n} className={cx('border-b border-line', n === 0 && 'font-medium')}>
              {cells.map((c, i) => (
                <td key={i} className="max-w-72 truncate py-1 pr-5">
                  {c}
                </td>
              ))}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
