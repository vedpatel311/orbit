import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'

import { api, ApiError } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Canvas, PageBrief } from '@/types'

import type { Doc } from './layout'

const WAIT = 600
/** Saves that go on after their screen was left, so that opening it again waits for them. */
const leaving = new Map<string, Promise<unknown>>()

export const useCanvases = () => useQuery({ queryKey: ['canvases'], queryFn: api.canvases })

export const useCanvas = (id: string) =>
  useQuery({
    queryKey: ['canvas', id],
    queryFn: async () => {
      await leaving.get(id)
      return api.canvas(id)
    },
    // The open canvas is the newest there is; it is only read when it is opened.
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  })

export function useCanvasActions(id: string) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const toast = useUi((s) => s.toast)
  const refresh = () => {
    for (const k of ['canvases', 'trash-items']) void client.invalidateQueries({ queryKey: [k] })
  }
  const onError = (e: Error) => toast(e.message, { tone: 'error' })
  const rename = useMutation({
    mutationFn: (name: string) => api.updateCanvas(id, { name }),
    onSuccess: (saved) => {
      client.setQueryData<Canvas>(['canvas', id], (old) => old && { ...old, name: saved.name })
      refresh()
    },
    onError,
  })
  const remove = useMutation({
    mutationFn: () => api.deleteCanvas(id),
    onSuccess: () => {
      void navigate('/canvas')
      refresh()
      toast('Moved to the trash', {
        action: {
          label: 'Undo',
          run: () => void api.restoreItem({ kind: 'canvas', id }).then(refresh),
        },
      })
    },
    onError,
  })
  return { rename, remove }
}

export type SaveState = 'saved' | 'saving' | 'error' | 'conflict'

/** The canvas being worked on: its content, undo steps, and saving after each change. */
export function useDoc(canvas: Canvas) {
  const client = useQueryClient()
  const [doc, setDoc] = useState<Doc>({ cards: canvas.cards, links: canvas.links })
  const [pages, setPages] = useState<Record<string, PageBrief>>(canvas.pages)
  const [state, setState] = useState<SaveState>('saved')
  const [steps, setSteps] = useState<{ past: Doc[]; future: Doc[] }>({ past: [], future: [] })
  const now = useRef(doc)
  const stored = useRef(doc)
  const version = useRef(canvas.version)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const running = useRef<Promise<void> | null>(null)
  const stuck = useRef(false)
  const again = useRef(() => {})

  const flush = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current)
    if (running.current) await running.current
    if (stuck.current || stored.current === now.current) return
    const sent = now.current
    running.current = api
      .updateCanvas(canvas.id, { ...sent, version: version.current })
      .then((saved) => {
        version.current = saved.version
        stored.current = sent
        setPages((old) => ({ ...old, ...saved.pages }))
        setState(now.current === sent ? 'saved' : 'saving')
        void client.invalidateQueries({ queryKey: ['canvases'] })
      })
      .catch((e: Error) => {
        const conflict = e instanceof ApiError && e.status === 409
        stuck.current = conflict
        setState(conflict ? 'conflict' : 'error')
        // Orbit may only be restarting.
        if (!conflict) timer.current = setTimeout(() => again.current(), 4000)
        throw e
      })
      .finally(() => (running.current = null))
    await running.current
  }, [canvas.id, client])

  const put = useCallback(
    (next: Doc) => {
      now.current = next
      setDoc(next)
      if (stuck.current) return
      setState('saving')
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush().catch(() => {}), WAIT)
    },
    [flush],
  )

  /** Remembers how things are now, as a step to go back to. Call it before a change. */
  const mark = useCallback(() => {
    const before = now.current
    setSteps(({ past }) => ({
      past: past.at(-1) === before ? past : [...past.slice(-99), before],
      future: [],
    }))
  }, [])
  const change = useCallback(
    (edit: (doc: Doc) => Doc) => {
      const next = edit(now.current)
      if (next === now.current) return
      mark()
      put(next)
    },
    [mark, put],
  )
  const step = (from: 'past' | 'future', to: 'past' | 'future') => {
    const target = steps[from].at(-1)
    if (!target) return
    setSteps({
      ...steps,
      [from]: steps[from].slice(0, -1),
      [to]: [...steps[to], now.current],
    })
    put(target)
  }

  /** After a change in another window: keep what is here, or take what is there. */
  const settle = async (mine: boolean) => {
    const other = await api.canvas(canvas.id)
    version.current = other.version
    stuck.current = false
    if (mine) return put({ ...now.current })
    now.current = stored.current = { cards: other.cards, links: other.links }
    setDoc(now.current)
    setPages(other.pages)
    setSteps({ past: [], future: [] })
    setState('saved')
  }

  useEffect(() => {
    again.current = () => void flush().catch(() => {})
    const warn = (e: BeforeUnloadEvent) => {
      if (stored.current === now.current) return
      void flush().catch(() => {})
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      const last = flush()
        .catch(() => {})
        .finally(() => {
          clearTimeout(timer.current)
          if (leaving.get(canvas.id) === last) leaving.delete(canvas.id)
        })
      leaving.set(canvas.id, last)
    }
  }, [canvas.id, flush])

  return {
    doc,
    pages,
    state,
    change,
    mark,
    /** For moving and resizing, which are one step from start to end. */
    put,
    now,
    flush,
    settle,
    undo: steps.past.length ? () => step('past', 'future') : null,
    redo: steps.future.length ? () => step('future', 'past') : null,
  }
}
