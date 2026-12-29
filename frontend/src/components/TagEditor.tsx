import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { api } from '@/services/api'

export function TagEditor({
  tags,
  onSave,
  onOpen,
  children,
}: {
  tags: string[]
  onSave: (tags: string[]) => void
  /** Makes each tag a button, for looking up what else has it. */
  onOpen?: (tag: string) => void
  children?: ReactNode
}) {
  const [text, setText] = useState('')
  const { data: known = [] } = useQuery({ queryKey: ['tags'], queryFn: api.tags })
  const add = () => {
    const names = text.split(/[,\s]+/).filter(Boolean)
    if (names.length) onSave([...tags, ...names])
    setText('')
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {tags.map((tag) => (
        <span
          key={tag}
          className="flex items-center gap-0.5 rounded-full py-px pr-1 pl-2 text-xs text-soft shadow-[inset_0_0_0_1px_var(--line)]"
        >
          {onOpen ? (
            <button type="button" className="hover:text-ink" onClick={() => onOpen(tag)}>
              {tag}
            </button>
          ) : (
            tag
          )}
          <button
            type="button"
            aria-label={`Remove tag ${tag}`}
            className="rounded p-0.5 hover:bg-active"
            onClick={() => onSave(tags.filter((t) => t !== tag))}
          >
            <X size={11} />
          </button>
        </span>
      ))}
      {children}
      <input
        aria-label="Add a tag"
        list="known-tags"
        placeholder="Add a tag"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault()
            add()
          }
        }}
        className="h-7 w-24 bg-transparent text-[13px] outline-none placeholder:text-faint"
      />
      <datalist id="known-tags">
        {known.map((t) => (
          <option key={t.name} value={t.name} />
        ))}
      </datalist>
    </div>
  )
}
