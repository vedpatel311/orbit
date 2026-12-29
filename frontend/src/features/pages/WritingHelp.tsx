import { useEffect, useRef, useState } from 'react'

import { inputClass } from '@/components/fields'
import { Button, Dialog } from '@/components/ui'
import { Answer } from '@/features/assistant/Answer'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { WritingAction } from '@/types'
import { cx } from '@/utils'

import type { schema } from './schema'

type OrbitEditor = typeof schema.BlockNoteEditor
type Block = OrbitEditor['document'][number]

export type Passage = {
  blocks: Block[]
  /** The whole page, rather than something picked in it. */
  whole: boolean
  /** Where a result is inserted. */
  after: string
}

const ACTIONS: Record<Exclude<WritingAction, 'custom'>, string> = {
  improve: 'Fix and clarify',
  rewrite: 'Rewrite',
  shorten: 'Shorten',
  expand: 'Expand',
  summarise: 'Summarise',
  explain: 'Explain',
  actions: 'Find action items',
  checklist: 'Make a checklist',
  concepts: 'List the main ideas',
}

const PLAIN = new Set([
  'paragraph',
  'heading',
  'quote',
  'bulletListItem',
  'numberedListItem',
  'checkListItem',
])

/** Whether Markdown can hold these blocks. Replacing anything else would lose part of it. */
function survivesMarkdown(blocks: Block[]): boolean {
  return blocks.every(
    (b) =>
      PLAIN.has(b.type) &&
      Array.isArray(b.content) &&
      b.content.every((i) => i.type === 'text' || i.type === 'link') &&
      survivesMarkdown(b.children as Block[]),
  )
}

/** Suggests a text and shows it. The page changes only when the user says so, in one undo step. */
export function WritingHelp({
  editor,
  passage,
  onClose,
}: {
  editor: OrbitEditor
  passage: Passage
  onClose: () => void
}) {
  const toast = useUi((s) => s.toast)
  const [custom, setCustom] = useState('')
  const [asked, setAsked] = useState<{ action: WritingAction; instruction: string } | null>(null)
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'writing' | 'done'>('idle')
  const [error, setError] = useState<string | null>(null)
  const running = useRef<AbortController | null>(null)
  useEffect(() => () => running.current?.abort(), [])

  const [source] = useState(() => editor.blocksToMarkdownLossy(passage.blocks))
  const replaceable = !passage.whole && survivesMarkdown(passage.blocks)

  const run = async (action: WritingAction, instruction = '') => {
    running.current?.abort()
    const stop = new AbortController()
    running.current = stop
    setAsked({ action, instruction })
    setText('')
    setError(null)
    setState('writing')
    try {
      let all = ''
      for await (const event of api.write({ action, text: source, instruction }, stop.signal)) {
        if (event.type === 'text') setText((all += event.text))
        else if (event.type === 'error') throw new Error(event.message)
      }
      if (!all.trim()) throw new Error('The model gave no answer. Try again.')
      setState('done')
    } catch (e) {
      if (stop.signal.aborted) return
      // Half a text must not look like a finished one, so it can't be used.
      setError((e as Error).message)
      setState('idle')
    }
  }

  const apply = (how: 'replace' | 'insert') => {
    const blocks = editor.tryParseMarkdownToBlocks(text.trim())
    if (how === 'replace') editor.replaceBlocks(passage.blocks, blocks)
    else editor.insertBlocks(blocks, passage.after, 'after')
    onClose()
    toast(how === 'replace' ? 'Text replaced' : 'Text inserted', {
      action: { label: 'Undo', run: () => void editor.undo() },
    })
  }

  return (
    <Dialog
      open
      wide="medium"
      onClose={onClose}
      title={passage.whole ? 'Work on this page' : 'Work on this text'}
    >
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(ACTIONS) as (keyof typeof ACTIONS)[]).map((action) => (
          <Button
            key={action}
            aria-pressed={asked?.action === action}
            className={cx(asked?.action === action && 'bg-active')}
            onClick={() => void run(action)}
          >
            {ACTIONS[action]}
          </Button>
        ))}
      </div>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (custom.trim()) void run('custom', custom.trim())
        }}
      >
        <input
          aria-label="Say what to do instead"
          placeholder="Or say what to do, like “translate to Spanish”"
          maxLength={1000}
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          className={cx(inputClass, 'flex-1')}
        />
        <Button type="submit" disabled={!custom.trim()}>
          Go
        </Button>
      </form>
      {asked && (
        <div
          aria-live="polite"
          aria-label="Suggestion"
          role="region"
          className="mt-4 max-h-[45vh] min-h-24 overflow-y-auto rounded-lg bg-side p-4"
        >
          {error ? (
            <p role="alert" className="text-[13px] text-danger">
              {error}
            </p>
          ) : text ? (
            <Answer text={text} sources={[]} />
          ) : (
            <p className="animate-pulse text-faint">Reading…</p>
          )}
        </div>
      )}
      <div className="mt-4 flex items-center gap-2">
        <p className="flex-1 text-xs text-faint">
          {state === 'done'
            ? replaceable || passage.whole
              ? 'Check it before you use it. You can undo it afterwards.'
              : 'This part holds more than plain text, so it can’t be replaced without losing some.'
            : 'Nothing changes until you choose to use the result.'}
        </p>
        {state === 'writing' && (
          <Button
            onClick={() => {
              running.current?.abort()
              setState('idle')
              setAsked(null)
            }}
          >
            Stop
          </Button>
        )}
        {state === 'done' && (
          <>
            <Button onClick={() => void run(asked!.action, asked!.instruction)}>Try again</Button>
            <Button variant={replaceable ? 'quiet' : 'primary'} onClick={() => apply('insert')}>
              Insert below
            </Button>
            {replaceable && (
              <Button variant="primary" onClick={() => apply('replace')}>
                Replace
              </Button>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
