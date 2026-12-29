import { codeBlockOptions } from '@blocknote/code-block'
import {
  BlockNoteSchema,
  createCodeBlockSpec,
  defaultBlockSpecs,
  defaultInlineContentSpecs,
} from '@blocknote/core'
import { createReactBlockSpec, createReactInlineContentSpec } from '@blocknote/react'
import { Info, Lightbulb, TriangleAlert } from 'lucide-react'
import { useNavigate } from 'react-router'

import { pageTitle } from '@/utils'

import { usePages } from './usePages'

const TONES = { note: Info, tip: Lightbulb, warning: TriangleAlert } as const
const ORDER = ['note', 'tip', 'warning'] as const

const callout = createReactBlockSpec(
  {
    type: 'callout',
    propSchema: { tone: { default: 'note', values: ORDER } },
    content: 'inline',
  },
  {
    render: ({ block, editor, contentRef }) => {
      const tone = block.props.tone
      const Icon = TONES[tone]
      const next = ORDER[(ORDER.indexOf(tone) + 1) % ORDER.length]!
      return (
        <div className="orbit-callout" data-tone={tone}>
          <button
            type="button"
            contentEditable={false}
            aria-label={`Callout style: ${tone}. Change to ${next}`}
            className="mt-1 h-fit shrink-0"
            onClick={() => editor.updateBlock(block, { type: 'callout', props: { tone: next } })}
          >
            <Icon size={17} strokeWidth={1.8} />
          </button>
          <div className="min-w-0 flex-1" ref={contentRef} />
        </div>
      )
    },
  },
)

function Mention({ pageId, title }: { pageId: string; title: string }) {
  const navigate = useNavigate()
  const { data: pages } = usePages()
  const page = pages?.find((p) => p.id === pageId)
  const go = () => page && navigate(`/pages/${pageId}`)
  return (
    <span
      role="link"
      tabIndex={0}
      className="orbit-mention"
      title={pages && !page ? 'This page is in the trash or was deleted' : undefined}
      style={pages && !page ? { opacity: 0.5, textDecoration: 'line-through' } : undefined}
      onClick={go}
      onKeyDown={(e) => e.key === 'Enter' && go()}
    >
      {page ? pageTitle(page) : title || 'Untitled'}
    </span>
  )
}

const pageMention = createReactInlineContentSpec(
  {
    type: 'pageMention',
    propSchema: { pageId: { default: '' }, title: { default: '' } },
    content: 'none',
  },
  { render: ({ inlineContent }) => <Mention {...inlineContent.props} /> },
)

export const schema = BlockNoteSchema.create({
  blockSpecs: {
    ...defaultBlockSpecs,
    codeBlock: createCodeBlockSpec(codeBlockOptions),
    callout: callout(),
  },
  inlineContentSpecs: { ...defaultInlineContentSpecs, pageMention },
})
