import { Paperclip } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button, IconButton } from '@/components/ui'

/** Where things are dropped in. Text and files both go straight to the inbox. */
export function Capture({
  onText,
  onFiles,
}: {
  onText: (text: string) => Promise<boolean>
  onFiles: (files: File[]) => void
}) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const add = async () => {
    if (!text.trim() || sending) return
    setSending(true)
    // What was typed stays here until it is safely stored.
    if (await onText(text)) setText('')
    setSending(false)
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void add()
      }}
      className="rounded-lg bg-raised p-3 shadow-lift focus-within:ring-1 focus-within:ring-accent"
    >
      <textarea
        autoFocus
        aria-label="Add to the inbox"
        placeholder="Write or paste anything: a thought, a link, some notes"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const files = [...e.clipboardData.files]
          if (!files.length) return
          e.preventDefault()
          onFiles(files)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void add()
          }
        }}
        className="field-sizing-content max-h-60 min-h-12 w-full resize-none bg-transparent px-1 outline-none placeholder:text-faint"
      />
      <div className="mt-1 flex items-center gap-2">
        <IconButton icon={Paperclip} label="Add files" onClick={() => picker.current?.click()} />
        <span className="flex-1 text-xs text-faint max-sm:hidden">
          You can also drop PDFs, pictures and CSV files on this screen
        </span>
        <Button
          type="submit"
          variant="primary"
          disabled={!text.trim() || sending}
          className="ml-auto"
        >
          Add
        </Button>
      </div>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        aria-label="Files"
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
    </form>
  )
}
