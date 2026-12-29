import { useQuery } from '@tanstack/react-query'
import { FileUp, Files as FilesIcon, LoaderCircle, Search } from 'lucide-react'
import { useDeferredValue, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'

import { Button, Empty, Problem } from '@/components/ui'
import { TopBar } from '@/layouts/TopBar'
import { api, fileUrl } from '@/services/api'
import { cx, formatBytes, timeAgo } from '@/utils'

import { FileDialog } from './FileDialog'
import { FileIcon, isPicture } from './FileIcon'
import { useFileActions, useFiles } from './useFiles'

const STATES = { waiting: 'Reading…', problem: 'Not searchable', read: '', none: '' }

export function FilesPage() {
  const list = useFiles()
  const { upload } = useFileActions()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const query = useDeferredValue(search.trim())
  const inside = useQuery({
    queryKey: ['file-search', query],
    queryFn: ({ signal }) => api.searchFiles(query, signal),
    enabled: query.length > 1,
    placeholderData: (old) => old,
  })
  const files = list.data ?? []
  const folders = [...new Set(files.map((f) => f.folder).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  )
  const wanted = params.get('folder') ?? ''
  // A folder is gone once its last file has left.
  const folder = folders.includes(wanted) ? wanted : ''
  const set = (key: string, value: string | null) =>
    setParams((old) => {
      const next = new URLSearchParams(old)
      if (value) next.set(key, value)
      else next.delete(key)
      return next
    })
  const found = query.length > 1 ? new Set(inside.data?.map((h) => h.entity_id)) : null
  const shown = files.filter(
    (f) =>
      (!folder || f.folder === folder) &&
      (!query || f.name.toLowerCase().includes(query.toLowerCase()) || found?.has(f.id)),
  )
  const add = (chosen: FileList | null) => {
    if (chosen?.length) upload.mutate({ files: [...chosen], folder })
  }
  const open = params.get('file')

  return (
    <>
      <TopBar
        current="Files"
        heading
        actions={
          <Button
            className="mr-1"
            disabled={upload.isPending}
            onClick={() => picker.current?.click()}
          >
            {upload.isPending ? (
              <LoaderCircle size={14} className="animate-spin" />
            ) : (
              <FileUp size={14} />
            )}
            Add files
          </Button>
        }
      />
      <input
        ref={picker}
        type="file"
        multiple
        aria-label="Files to add"
        className="hidden"
        onChange={(e) => {
          add(e.target.files)
          e.target.value = ''
        }}
      />
      <div
        className={cx('flex-1 overflow-y-auto', over && 'bg-hover')}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          add(e.dataTransfer.files)
        }}
      >
        <div className="mx-auto max-w-4xl px-8 py-6 max-sm:px-4">
          {list.error && <Problem error={list.error} retry={() => void list.refetch()} />}
          {list.data?.length === 0 && (
            <Empty title="No files yet" icon={FilesIcon}>
              Drop files here. They are copied into Orbit on this computer, and the text in PDF,
              Word, Excel and text files can be searched.
            </Empty>
          )}
          {files.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-1">
              {folders.length > 0 && (
                <div role="group" aria-label="Folders" className="flex flex-wrap gap-0.5">
                  {['', ...folders].map((name) => (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={name === folder}
                      onClick={() => set('folder', name || null)}
                      className={cx(
                        'h-7 rounded-md px-2.5 text-[13px]',
                        name === folder
                          ? 'bg-active font-medium'
                          : 'text-faint hover:bg-hover hover:text-ink',
                      )}
                    >
                      {name || 'All'}
                    </button>
                  ))}
                </div>
              )}
              <label className="ml-auto flex h-7 items-center gap-1.5 rounded-md px-2 text-faint focus-within:bg-hover hover:bg-hover">
                <Search size={14} />
                <input
                  type="search"
                  aria-label="Search files"
                  placeholder="Search names and contents"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-48 bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
                />
              </label>
            </div>
          )}
          <ul className="border-t border-line empty:hidden">
            {shown.map((f) => (
              <li key={f.id} className="border-b border-line">
                <button
                  type="button"
                  onClick={() => set('file', f.id)}
                  className="flex min-h-12 w-full items-center gap-3 px-1 text-left text-[13px] hover:bg-hover"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-hover">
                    {isPicture(f.mime) ? (
                      <img
                        src={fileUrl(f.id)}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    ) : (
                      <FileIcon mime={f.mime} />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{f.name}</span>
                  <span className="text-xs text-faint">{STATES[f.text_state]}</span>
                  {!folder && f.folder && <span className="text-xs text-soft">{f.folder}</span>}
                  <span className="w-16 text-right text-xs text-faint tabular-nums">
                    {formatBytes(f.size)}
                  </span>
                  <span className="w-24 text-right text-xs text-faint max-sm:hidden">
                    {timeAgo(f.created_at)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {files.length > 0 && !shown.length && !inside.isFetching && (
            <p className="py-4 text-[13px] text-soft">No file fits this search.</p>
          )}
        </div>
      </div>
      {open && (
        <FileDialog key={open} id={open} folders={folders} onClose={() => set('file', null)} />
      )}
    </>
  )
}
