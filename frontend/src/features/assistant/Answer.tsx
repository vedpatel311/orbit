import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

import { useOpenEntity } from '@/features/palette/useOpenEntity'
import type { Source } from '@/types'

const PLUGINS = [remarkGfm]

/** The model's Markdown, without HTML or outside links, and with [1] opening its source. */
export function Answer({ text, sources }: { text: string; sources: Source[] }) {
  const open = useOpenEntity()
  const linked = text.replace(/\[(\d+)\](?!\()/g, (whole, n) =>
    sources.some((s) => s.number === Number(n)) ? `[${n}](#source-${n})` : whole,
  )
  return (
    <div className="answer">
      <Markdown
        remarkPlugins={PLUGINS}
        disallowedElements={['img']}
        components={{
          a: ({ href, children }) => {
            const source = sources.find((s) => href === `#source-${s.number}`)
            // The model may have copied or made up any other address.
            if (!source) return <span>{children}</span>
            return (
              <button
                type="button"
                title={source.title}
                aria-label={`Source ${source.number}: ${source.title}`}
                onClick={() => void open(source.kind, source.entity_id)}
                className="mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-accent-soft px-1 align-[1px] text-[11px] font-semibold text-accent tabular-nums hover:bg-accent hover:text-on-accent"
              >
                {children}
              </button>
            )
          },
        }}
      >
        {linked}
      </Markdown>
    </div>
  )
}
