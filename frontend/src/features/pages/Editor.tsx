import '@blocknote/mantine/style.css'

import { syntaxHighlighter } from '@blocknote/code-block'
import { filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from '@blocknote/core'
import { BlockNoteView } from '@blocknote/mantine'
import {
  FormattingToolbar,
  FormattingToolbarController,
  getDefaultReactSlashMenuItems,
  getFormattingToolbarItems,
  SuggestionMenuController,
  useComponentsContext,
  useCreateBlockNote,
} from '@blocknote/react'
import { FilePlus2, Info, WandSparkles } from 'lucide-react'
import { useEffect, useState } from 'react'

import { PageIcon } from '@/components/PageIcon'
import { api, fileUrl } from '@/services/api'
import { useAiStatus } from '@/features/assistant/useAi'
import { useUi } from '@/stores/ui'
import type { BlockJson, PageSummary } from '@/types'
import { pageTitle } from '@/utils'

import { schema } from './schema'
import { usePageActions, usePages } from './usePages'
import { WritingHelp, type Passage } from './WritingHelp'

type Props = {
  pageId: string
  content: BlockJson[]
  dark: boolean
  onChange: (content: BlockJson[]) => void
  onReady: (focus: () => void) => void
}

export default function Editor({ pageId, content, dark, onChange, onReady }: Props) {
  const { data: pages = [] } = usePages()
  const { refresh } = usePageActions()
  const toast = useUi((s) => s.toast)

  const editor = useCreateBlockNote({
    schema,
    extensions: [syntaxHighlighter],
    domAttributes: { editor: { 'aria-label': 'Page text' } },
    initialContent: content.length ? (content as never) : undefined,
    tables: { headers: true, splitCells: true, cellBackgroundColor: true, cellTextColor: true },
    uploadFile: async (file) => {
      try {
        const stored = await api.upload(file)
        return { props: { url: fileUrl(stored.id), name: file.name } }
      } catch (error) {
        toast((error as Error).message, { tone: 'error' })
        throw error
      }
    },
  })

  const ai = useAiStatus().data?.settings.enabled ?? false
  const [passage, setPassage] = useState<Passage | null>(null)
  const helpWithSelection = () => {
    const blocks = editor.getSelection()?.blocks ?? [editor.getTextCursorPosition().block]
    setPassage({ blocks, whole: false, after: blocks.at(-1)!.id })
  }

  useEffect(() => onReady(() => editor.focus()), [editor, onReady])

  const mention = (page: Pick<PageSummary, 'id' | 'title'>) =>
    editor.insertInlineContent([
      { type: 'pageMention', props: { pageId: page.id, title: page.title } },
      ' ',
    ])

  const slashItems = () => [
    ...getDefaultReactSlashMenuItems(editor),
    {
      title: 'Callout',
      subtext: 'Text that stands out',
      aliases: ['note', 'tip', 'warning', 'info'],
      group: 'Basic blocks',
      icon: <Info size={18} />,
      onItemClick: () => insertOrUpdateBlockForSlashMenu(editor, { type: 'callout' }),
    },
    ...(ai
      ? [
          {
            title: 'Work on this page with AI',
            subtext: 'Summarise it, find action items and more',
            aliases: ['ai', 'summarise', 'summarize', 'write', 'actions'],
            group: 'Orbit',
            icon: <WandSparkles size={18} />,
            onItemClick: () =>
              setPassage({
                blocks: editor.document,
                whole: true,
                after: editor.getTextCursorPosition().block.id,
              }),
          },
        ]
      : []),
    {
      title: 'New page inside',
      subtext: 'Create a subpage and link to it',
      aliases: ['page', 'subpage', 'child'],
      group: 'Orbit',
      icon: <FilePlus2 size={18} />,
      onItemClick: () =>
        void api
          .createPage({ parent_id: pageId })
          .then((page) => {
            refresh()
            mention(page)
          })
          .catch((error: Error) => toast(error.message, { tone: 'error' })),
    },
  ]

  return (
    <BlockNoteView
      editor={editor}
      theme={dark ? 'dark' : 'light'}
      slashMenu={false}
      formattingToolbar={false}
      onChange={() => onChange(editor.document as unknown as BlockJson[])}
    >
      <FormattingToolbarController
        formattingToolbar={() => (
          <FormattingToolbar>
            {ai && <AiButton key="ai" onClick={helpWithSelection} />}
            {getFormattingToolbarItems()}
          </FormattingToolbar>
        )}
      />
      {passage && (
        <WritingHelp editor={editor} passage={passage} onClose={() => setPassage(null)} />
      )}
      <SuggestionMenuController
        triggerCharacter="/"
        getItems={async (query) => filterSuggestionItems(slashItems(), query)}
      />
      <SuggestionMenuController
        triggerCharacter="@"
        getItems={async (query) =>
          pages
            .filter(
              (p) => p.id !== pageId && pageTitle(p).toLowerCase().includes(query.toLowerCase()),
            )
            .slice(0, 8)
            .map((p) => ({
              title: pageTitle(p),
              group: 'Link to page',
              icon: <PageIcon name={p.icon} />,
              onItemClick: () => mention(p),
            }))
        }
      />
    </BlockNoteView>
  )
}

function AiButton({ onClick }: { onClick: () => void }) {
  const Components = useComponentsContext()!
  return (
    <Components.FormattingToolbar.Button
      label="Work on this with AI"
      mainTooltip="Work on this with AI"
      icon={<WandSparkles size={16} />}
      onClick={onClick}
    />
  )
}
