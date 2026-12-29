import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { PageSaver, recoverDraft, type SaveStatus } from '@/features/pages/saver'
import { ApiError, type SaveBody } from '@/services/api'
import type { BlockJson, Page } from '@/types'

const text = (t: string): BlockJson[] => [{ type: 'paragraph', content: t }]

function fakeServer() {
  const server = {
    version: 1,
    content: text('start'),
    calls: [] as SaveBody[],
    fail: null as ApiError | null,
    gate: null as Promise<void> | null,
    send: async (_id: string, body: SaveBody) => {
      server.calls.push(body)
      if (server.gate) await server.gate
      if (server.fail) throw server.fail
      if (body.base_version !== server.version) throw new ApiError(409, 'stale')
      server.version++
      server.content = body.content ?? server.content
      return { id: 'p', version: server.version, content: server.content } as Page
    },
  }
  return server
}

let store: Storage
let statuses: SaveStatus[]
beforeEach(() => {
  vi.useFakeTimers()
  const data = new Map<string, string>()
  store = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  } as Storage
  statuses = []
})
afterEach(() => vi.useRealTimers())

const make = (server: ReturnType<typeof fakeServer>) =>
  new PageSaver(
    'p',
    1,
    server.send,
    (s) => statuses.push(s),
    () => {},
    store,
  )
const pageAt = (version: number, content: BlockJson[]) =>
  ({ id: 'p', title: '', version, content }) as Page

test('rapid edits become one save with the latest text', async () => {
  const server = fakeServer()
  const saver = make(server)
  for (const t of ['a', 'ab', 'abc']) saver.edit({ content: text(t) })
  await vi.runAllTimersAsync()
  expect(server.calls).toEqual([{ base_version: 1, content: text('abc') }])
  expect(saver.status).toBe('saved')
})

test('typing during a save queues a second one on the new version', async () => {
  const server = fakeServer()
  let open = () => {}
  server.gate = new Promise((r) => (open = r))
  const saver = make(server)
  saver.edit({ content: text('one') })
  await vi.advanceTimersByTimeAsync(700)
  saver.edit({ content: text('two') })
  await vi.advanceTimersByTimeAsync(5000)
  expect(server.calls).toHaveLength(1)
  open()
  await vi.runAllTimersAsync()
  expect(server.calls.map((c) => c.base_version)).toEqual([1, 2])
  expect(server.content).toEqual(text('two'))
})

test('an unreachable server is retried and keeps a draft meanwhile', async () => {
  const server = fakeServer()
  server.fail = new ApiError(0, 'down')
  const saver = make(server)
  saver.edit({ content: text('kept') })
  await vi.advanceTimersByTimeAsync(2000)
  expect(saver.status).toBe('offline')
  expect(recoverDraft(pageAt(1, text('start')), store)).toMatchObject({ kind: 'apply' })
  server.fail = null
  await vi.runAllTimersAsync()
  expect(server.content).toEqual(text('kept'))
  expect(recoverDraft(pageAt(2, text('kept')), store)).toEqual({ kind: 'none' })
})

test('a conflict stops saving until the person decides', async () => {
  const server = fakeServer()
  server.version = 5
  const saver = make(server)
  saver.edit({ content: text('mine') })
  await vi.runAllTimersAsync()
  expect(saver.status).toBe('conflict')
  saver.edit({ content: text('mine, longer') })
  await vi.runAllTimersAsync()
  expect(server.calls).toHaveLength(1)
  await saver.overwrite(5)
  expect(server.calls[1]).toEqual({
    base_version: 5,
    content: text('mine, longer'),
    keep_replaced: true,
  })
  expect(saver.status).toBe('saved')
})

test('flush waits for the running save and the queued one', async () => {
  const server = fakeServer()
  const saver = make(server)
  saver.edit({ title: 'T' })
  const first = saver.flush()
  saver.edit({ content: text('later') })
  await vi.runAllTimersAsync()
  await first
  await saver.flush()
  expect(server.content).toEqual(text('later'))
})

test('drafts are matched to the version they were written on', async () => {
  const server = fakeServer()
  server.gate = new Promise(() => {})
  const saver = make(server)
  saver.edit({ content: text('one') })
  await vi.advanceTimersByTimeAsync(700)
  saver.edit({ content: text('two') })
  saver.persistOnExit()
  expect(server.calls).toHaveLength(1) // Never two at once, even on exit.
  // The interrupted save may or may not have reached the server.
  expect(recoverDraft(pageAt(1, text('start')), store).kind).toBe('apply')
  expect(recoverDraft(pageAt(2, text('one')), store).kind).toBe('apply')
  expect(recoverDraft(pageAt(3, text('other')), store).kind).toBe('diverged')
  expect(recoverDraft(pageAt(3, text('two')), store).kind).toBe('none')
})
