import { useQuery } from '@tanstack/react-query'
import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'

import { inputClass } from '@/components/fields'
import { Button, Dialog } from '@/components/ui'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Task, TaskInput } from '@/types'
import { cx } from '@/utils'

import { useTaskActions } from './useTasks'

type Idea = {
  title: string
  due_date: string | null
  estimate_minutes: number | null
  /** Where in the page it comes from. */
  quote?: string
  sameAs?: string
  wanted: boolean
}

/** Tasks the model found in a page, or steps for a big task. They exist once they are added. */
export function TaskIdeas({
  pageId,
  parent,
  onClose,
}: {
  pageId?: string
  parent?: Task
  onClose: () => void
}) {
  const { refresh } = useTaskActions()
  const toast = useUi((s) => s.toast)
  const [edits, setEdits] = useState<Record<number, Partial<Idea>>>({})
  const [saving, setSaving] = useState(false)
  const found = useQuery({
    queryKey: ['task-ideas', pageId, parent?.id],
    queryFn: async (): Promise<Idea[]> =>
      parent
        ? (await api.stepsOfTask(parent.id)).map((s) => ({ ...s, due_date: null, wanted: true }))
        : (await api.tasksInPage(pageId!)).map((t) => ({
            ...t,
            estimate_minutes: null,
            sameAs: t.same_as?.title,
            wanted: !t.same_as,
          })),
    // Asked once each time this opens, and never again behind the user's changes.
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  })
  const ideas = (found.data ?? []).map((idea, i) => ({ ...idea, ...edits[i] }))
  const edit = (i: number, change: Partial<Idea>) =>
    setEdits({ ...edits, [i]: { ...edits[i], ...change } })
  const wanted = ideas.filter((idea) => idea.wanted && idea.title.trim())

  const add = async () => {
    setSaving(true)
    const links: TaskInput = parent ? { parent_id: parent.id } : { page_ids: [pageId!] }
    try {
      await api.createTasks(
        wanted.map(({ title, due_date, estimate_minutes }) => ({
          ...links,
          title,
          due_date,
          estimate_minutes,
        })),
      )
      refresh()
      toast(`Added ${wanted.length} ${wanted.length === 1 ? 'task' : 'tasks'}`)
      onClose()
    } catch (e) {
      toast((e as Error).message, { tone: 'error' })
      setSaving(false)
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      wide="medium"
      title={parent ? 'Steps for this task' : 'Tasks in this page'}
      description="From the local model. Untick or change what doesn’t fit."
    >
      {found.isFetching && (
        <p role="status" className="flex items-center gap-2 py-6 text-[13px] text-faint">
          <LoaderCircle size={14} className="animate-spin motion-reduce:hidden" />
          {parent ? 'Thinking of steps…' : 'Reading the page…'}
        </p>
      )}
      {found.error && !found.isFetching && (
        <div role="alert" className="flex items-center gap-3 py-4 text-[13px]">
          <p className="flex-1 text-danger">{found.error.message}</p>
          <Button onClick={() => void found.refetch()}>Try again</Button>
        </div>
      )}
      {found.data && !ideas.length && (
        <p className="py-4 text-[13px] text-soft">
          {parent ? 'The model had no steps to suggest.' : 'Nothing to do was found in this page.'}
        </p>
      )}
      {ideas.length > 0 && (
        <>
          <ul className="space-y-3">
            {ideas.map((idea, i) => (
              <li key={i} className="flex gap-2.5">
                <input
                  type="checkbox"
                  aria-label={`Add ${idea.title}`}
                  checked={idea.wanted}
                  onChange={(e) => edit(i, { wanted: e.target.checked })}
                  className="mt-2 size-4 shrink-0 accent-accent"
                />
                <div className={cx('min-w-0 flex-1', !idea.wanted && 'opacity-60')}>
                  <div className="flex gap-2">
                    <input
                      aria-label={`Title ${i + 1}`}
                      value={idea.title}
                      maxLength={500}
                      onChange={(e) => edit(i, { title: e.target.value })}
                      className={cx(inputClass, 'min-w-0 flex-1')}
                    />
                    {parent ? (
                      idea.estimate_minutes && (
                        <span className="self-center text-xs whitespace-nowrap text-faint">
                          about {idea.estimate_minutes} min
                        </span>
                      )
                    ) : (
                      <input
                        type="date"
                        aria-label={`Due date ${i + 1}`}
                        value={idea.due_date ?? ''}
                        onChange={(e) => edit(i, { due_date: e.target.value || null })}
                        className={inputClass}
                      />
                    )}
                  </div>
                  {idea.quote && (
                    <p className="mt-1 line-clamp-2 text-xs text-faint">“{idea.quote}”</p>
                  )}
                  {idea.sameAs && (
                    <p className="mt-1 text-xs text-warn">
                      You may have this already: {idea.sameAs}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-5 flex justify-end gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!wanted.length || saving}
              onClick={() => void add()}
            >
              Add {wanted.length} {wanted.length === 1 ? 'task' : 'tasks'}
            </Button>
          </div>
        </>
      )}
    </Dialog>
  )
}
