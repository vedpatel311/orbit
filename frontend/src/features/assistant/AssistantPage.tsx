import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowUp,
  CalendarDays,
  File,
  Rows3,
  Shapes,
  CircleCheck,
  FileText,
  Folders,
  MessageCircleQuestionMark,
  Plus,
  Square,
  Trash2,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate, useParams } from 'react-router'

import { Button, IconButton, Problem } from '@/components/ui'
import { useOpenEntity } from '@/features/palette/useOpenEntity'
import { TopBar } from '@/layouts/TopBar'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { ChatMessage, Source } from '@/types'
import { cx, timeAgo } from '@/utils'

import { Answer } from './Answer'
import { useAiStatus } from './useAi'

/** The question being answered right now. Once stored, the conversation itself shows it. */
type Live = {
  conversationId: string | null
  question: string
  sources: Source[]
  text: string
  error?: string
  /** How many messages came before it. The stored answer arrives while this one still shows. */
  after: number
}

const stored = (id: string) => ({
  queryKey: ['conversation', id],
  queryFn: () => api.conversation(id),
  staleTime: 0,
})

export function AssistantPage() {
  const { conversationId = null } = useParams()
  const { state } = useLocation() as { state: { question?: string } | null }
  const navigate = useNavigate()
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const status = useAiStatus()
  const list = useQuery({ queryKey: ['conversations'], queryFn: api.conversations })
  const [draft, setDraft] = useState(state?.question ?? '')
  const [live, setLive] = useState<Live | null>(null)
  const shown = live?.conversationId === conversationId ? live : null
  // While an answer is being written the server already has the question; reading it now would
  // show the question twice.
  const chat = useQuery({ ...stored(conversationId ?? ''), enabled: !!conversationId && !shown })
  const running = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)

  // Leaving the screen stops the model; what it wrote so far is kept.
  useEffect(() => () => running.current?.abort(), [])
  const messages = (conversationId && chat.data?.slice(0, shown?.after)) || []
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, shown?.text, shown?.question])

  const ask = async (question: string) => {
    const stop = new AbortController()
    running.current = stop
    let turn: Live = { conversationId, question, sources: [], text: '', after: messages.length }
    const show = (change: Partial<Live>) => setLive((turn = { ...turn, ...change }))
    show({})
    setDraft('')
    try {
      for await (const event of api.ask(question, conversationId, stop.signal)) {
        if (event.type === 'start') {
          show({ conversationId: event.conversation_id, sources: event.sources })
          if (!conversationId) navigate(`/ask/${event.conversation_id}`, { replace: true })
        } else if (event.type === 'text') show({ text: turn.text + event.text })
        else if (event.type === 'error') show({ error: event.message })
      }
    } catch (error) {
      if (!stop.signal.aborted) {
        toast((error as Error).message, { tone: 'error' })
        if (!turn.text) setDraft(question)
      }
    }
    running.current = null
    // Swap to the stored answer once it is here, so it is never shown twice or missing. After a
    // stop, the server stores what it had when the model's next word arrives.
    for (let tries = 0; turn.conversationId && tries < 12; tries++) {
      const all = await client.fetchQuery(stored(turn.conversationId)).catch(() => null)
      if (!all || all.at(-1)?.role === 'assistant') break
      await new Promise((done) => setTimeout(done, 400))
    }
    setLive(null)
    void client.invalidateQueries({ queryKey: ['conversations'] })
  }

  const remove = async (id: string) => {
    await api.deleteConversation(id).catch((e: Error) => toast(e.message, { tone: 'error' }))
    void client.invalidateQueries({ queryKey: ['conversations'] })
    if (id === conversationId) navigate('/ask')
  }
  const ready = status.data?.ready
  const empty = !messages.length && !shown

  return (
    <>
      <TopBar
        current="Ask"
        heading
        actions={
          conversationId && (
            <Button className="mr-1" onClick={() => navigate('/ask')}>
              <Plus size={14} /> New question
            </Button>
          )
        }
      />
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex min-h-full max-w-2xl flex-col px-8 py-7">
              {chat.error && <Problem error={chat.error} retry={() => navigate('/ask')} />}
              {empty && !conversationId && <Welcome onPick={(q) => void ask(q)} ready={!!ready} />}
              {messages.map((m) => (
                <Turn key={m.id} message={m} />
              ))}
              {shown && (
                <>
                  <Question text={shown.question} />
                  <div aria-live="polite" className="mb-8">
                    {shown.text ? (
                      <Answer text={shown.text} sources={shown.sources} />
                    ) : (
                      !shown.error && (
                        <p className="animate-pulse text-faint">
                          {shown.sources.length
                            ? `Reading ${shown.sources.length} ${shown.sources.length === 1 ? 'source' : 'sources'}…`
                            : 'Looking through your workspace…'}
                        </p>
                      )
                    )}
                    {shown.error && (
                      <p role="alert" className="mt-2 text-[13px] text-danger">
                        {shown.error}
                      </p>
                    )}
                  </div>
                </>
              )}
              <div ref={end} />
            </div>
          </div>
          <div className="mx-auto w-full max-w-2xl px-8 pb-6">
            {status.data && !ready && (
              <p className="mb-2 text-[13px] text-soft">
                {status.data.problem}{' '}
                <Link to="/settings" className="underline underline-offset-2">
                  Open AI settings
                </Link>
              </p>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (draft.trim() && ready !== false && !live) void ask(draft.trim())
              }}
              className="flex items-end rounded-xl bg-raised shadow-lift transition-shadow focus-within:shadow-pop"
            >
              <textarea
                autoFocus
                aria-label="Question"
                rows={1}
                maxLength={4000}
                placeholder="Ask about anything in your workspace"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    e.currentTarget.form?.requestSubmit()
                  }
                }}
                className="field-sizing-content max-h-48 flex-1 resize-none bg-transparent px-4 py-3 outline-none placeholder:text-faint"
              />
              {live ? (
                <button
                  type="button"
                  aria-label="Stop"
                  onClick={() => running.current?.abort()}
                  className="m-2 flex size-7 items-center justify-center rounded-lg bg-primary text-on-primary"
                >
                  <Square size={11} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="submit"
                  aria-label="Ask"
                  disabled={!draft.trim() || ready === false}
                  className="m-2 flex size-7 items-center justify-center rounded-lg bg-primary text-on-primary disabled:opacity-25"
                >
                  <ArrowUp size={16} />
                </button>
              )}
            </form>
          </div>
        </div>
        {!!list.data?.length && (
          <aside
            aria-label="Earlier questions"
            className="w-60 shrink-0 overflow-y-auto border-l border-line p-3 max-lg:hidden"
          >
            <h2 className="mb-1 pl-2 text-[13px] font-semibold">Earlier</h2>
            {list.data.map((c) => (
              <div key={c.id} className="group relative">
                <NavLink
                  to={`/ask/${c.id}`}
                  className={({ isActive }) =>
                    cx(
                      'block rounded-md py-1.5 pr-8 pl-2 hover:bg-hover',
                      isActive && 'bg-hover font-medium',
                    )
                  }
                >
                  <span className="block truncate text-[13px]">{c.title}</span>
                  <span className="block text-xs font-normal text-faint">
                    {timeAgo(c.updated_at)}
                  </span>
                </NavLink>
                <IconButton
                  icon={Trash2}
                  label={`Delete “${c.title}”`}
                  tip={false}
                  className="absolute top-2 right-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  onClick={() => void remove(c.id)}
                />
              </div>
            ))}
          </aside>
        )}
      </div>
    </>
  )
}

const EXAMPLES = ['What is due this week?', 'What have I written about lately?']

function Welcome({ onPick, ready }: { onPick: (question: string) => void; ready: boolean }) {
  return (
    <div className="my-auto pb-10">
      <MessageCircleQuestionMark size={26} strokeWidth={1.6} className="mb-4 text-accent" />
      <h2 className="text-[22px] font-semibold tracking-[-0.02em]">Ask your own notes</h2>
      <p className="mt-1.5 max-w-md text-soft">
        Orbit looks through your pages, tasks, projects and calendar, and answers with a link to
        each source. It runs on this computer, and small models make mistakes, so check the sources.
      </p>
      {ready && (
        <div className="mt-5 flex flex-wrap gap-2">
          {EXAMPLES.map((q) => (
            <Button key={q} onClick={() => onPick(q)}>
              {q}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

const Question = ({ text }: { text: string }) => (
  <p className="mb-4 max-w-[85%] self-end rounded-xl bg-hover px-3.5 py-2 whitespace-pre-wrap">
    {text}
  </p>
)

const KIND_ICONS = {
  page: FileText,
  task: CircleCheck,
  project: Folders,
  event: CalendarDays,
  record: Rows3,
  canvas: Shapes,
  file: File,
  agenda: CircleCheck,
}

function Turn({ message: m }: { message: ChatMessage }) {
  const open = useOpenEntity()
  if (m.role === 'user') return <Question text={m.content} />
  return (
    <div className="mb-8">
      <Answer text={m.content} sources={m.sources} />
      {m.status !== 'done' && (
        <p className="mt-2 text-xs text-faint">
          {m.status === 'stopped' ? 'Stopped before the end.' : 'The model failed before the end.'}
        </p>
      )}
      {m.sources.length > 0 && (
        <ul aria-label="Sources" className="mt-3 flex flex-wrap gap-1.5">
          {m.sources.map((s) => {
            const Icon = KIND_ICONS[s.kind as keyof typeof KIND_ICONS] ?? FileText
            return (
              <li key={s.number}>
                <button
                  type="button"
                  onClick={() => void open(s.kind, s.entity_id)}
                  className="flex h-7 max-w-64 items-center gap-1.5 rounded-md px-2 text-xs text-soft shadow-lift hover:bg-hover"
                >
                  <Icon size={13} className="shrink-0 text-faint" />
                  <span className="truncate">{s.title}</span>
                  <span className="text-faint tabular-nums">{s.number}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
