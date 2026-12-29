import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'

import { api } from '@/services/api'
import type { TaskInput } from '@/types'
import { cx } from '@/utils'
import { dueLabel, repeatLabel } from '@/utils/dates'

import { PRIORITIES } from './TaskRow'
import { useTaskActions } from './useTasks'

/** One line in, one task out. Dates, #tags and !priority are recognised and shown first. */
export function QuickAdd({
  defaults,
  placeholder = 'Add a task, like “Send draft friday #work !high”',
  autoFocus,
  flush,
  onAdded,
}: {
  defaults?: TaskInput
  placeholder?: string
  autoFocus?: boolean
  /** Fills the width of a list instead of standing in a box. */
  flush?: boolean
  onAdded?: () => void
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const { create } = useTaskActions()
  const typed = text.trim()
  const { data: parsed } = useQuery({
    queryKey: ['parse', typed],
    queryFn: ({ signal }) => api.parseTask(typed, signal),
    enabled: !!typed,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    gcTime: 60_000,
  })
  const found =
    typed && parsed
      ? [
          parsed.recurrence && repeatLabel(parsed.recurrence),
          parsed.due_date && `Due ${dueLabel(parsed.due_date).toLowerCase()}`,
          parsed.priority > 0 && `${PRIORITIES[parsed.priority]} priority`,
          ...parsed.tags.map((t) => `#${t}`),
        ].filter(Boolean)
      : []

  const submit = async () => {
    if (!typed || busy) return
    setBusy(true)
    try {
      const { due_date, ...rest } = await api.parseTask(typed)
      await create.mutateAsync({ ...defaults, ...rest, due_date: due_date ?? defaults?.due_date })
      setText('')
      onAdded?.()
    } catch {
      // The mutation already reported it, and the text stays for another try.
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
      className={
        flush ? 'border-b border-line' : 'rounded-lg bg-raised shadow-lift focus-within:shadow-pop'
      }
    >
      <div className={cx('flex items-center gap-3', flush ? 'px-6' : 'px-3')}>
        <Plus size={17} strokeWidth={1.8} className="shrink-0 text-faint" />
        <input
          aria-label="Add a task"
          autoFocus={autoFocus}
          placeholder={placeholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="h-10 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-faint"
        />
      </div>
      {found.length > 0 && (
        <p className={cx('flex flex-wrap gap-1.5 pb-2.5', flush ? 'pl-[53px]' : 'pl-[41px]')}>
          {found.map((part) => (
            <span
              key={String(part)}
              className="animate-settle rounded bg-accent-soft px-1.5 py-0.5 text-xs text-accent"
            >
              {part}
            </span>
          ))}
        </p>
      )}
    </form>
  )
}
