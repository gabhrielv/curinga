import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { unwrap } from '../net/api'
import type { SocketLike } from '../net/ws'
import type { FromWorker, ToWorker } from './messages'

/** The worker as the page sees it: what it was told, and a way to answer. */
class FakeWorker {
  static all: FakeWorker[] = []
  told: ToWorker[] = []
  ended = false
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  constructor() {
    FakeWorker.all.push(this)
  }
  postMessage(message: ToWorker) {
    this.told.push(message)
  }
  terminate() {
    this.ended = true
  }
  say(message: FromWorker) {
    this.onmessage?.({ data: message } as MessageEvent<FromWorker>)
  }
  asked(path: string) {
    const found = this.told.find((m) => m.kind === 'request' && m.path === path)
    if (found?.kind !== 'request') throw new Error(`nobody asked for ${path}`)
    return found
  }
}

type Transport = typeof import('./transport')
let local: Transport
let localStatus: typeof import('./status').localStatus
const worker = () => FakeWorker.all.at(-1)!
const ask = (path: string, init?: RequestInit) => local.localFetch(new Request(`http://localhost${path}`, init))
const settled = () => vi.advanceTimersByTimeAsync(0)

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  FakeWorker.all = []
  vi.stubGlobal('Worker', FakeWorker)
  local = await import('./transport')
  localStatus = (await import('./status')).localStatus
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('requests', () => {
  it('gives each its own answer, whatever the order', async () => {
    const one = ask('/api/me')
    const other = ask('/api/runs?x=1', { method: 'POST', body: '{"creditor":"casa"}' })
    await settled()
    expect(FakeWorker.all).toHaveLength(1)
    const [me, runs] = [worker().asked('/api/me'), worker().asked('/api/runs?x=1')]
    expect(me).toMatchObject({ method: 'GET', body: null })
    expect(runs).toMatchObject({ method: 'POST', body: '{"creditor":"casa"}' })
    worker().say({ kind: 'answer', id: runs.id, status: 409, body: '{"error":{}}' })
    worker().say({ kind: 'answer', id: me.id, status: 200, body: '{"id":"x"}' })
    expect((await other).status).toBe(409)
    expect(await (await one).json()).toEqual({ id: 'x' })
  })

  it('takes an answer with nothing in it', async () => {
    const answer = ask('/api/runs/current/abandon', { method: 'POST' })
    await settled()
    worker().say({ kind: 'answer', id: worker().asked('/api/runs/current/abandon').id, status: 204, body: '' })
    expect((await answer).status).toBe(204)
  })
})

describe('the socket', () => {
  const open = () => {
    const socket = local.localSocket('ws://localhost/ws')
    const seen: string[] = []
    socket.onopen = () => seen.push('open')
    socket.onmessage = (event) => seen.push(String(event.data))
    socket.onclose = (event) => seen.push(`close ${event.code}`)
    return { socket, seen }
  }
  const connOf = (n = 0) => worker().told.filter((m) => m.kind === 'open')[n]!.conn

  it('opens when the game does, talks and closes', async () => {
    const { socket, seen }: { socket: SocketLike; seen: string[] } = open()
    await settled()
    expect([socket.readyState, seen]).toEqual([0, []])
    const conn = connOf()
    worker().say({ kind: 'opened', conn })
    expect([socket.readyState, seen]).toEqual([1, ['open']])
    socket.send('{"type":"ping"}')
    expect(worker().told.at(-1)).toEqual({ kind: 'say', conn, text: '{"type":"ping"}' })
    worker().say({ kind: 'said', conn, text: '{"type":"pong"}' })
    socket.close(1000)
    worker().say({ kind: 'said', conn, text: 'too late' })
    await settled()
    expect(worker().told.at(-1)).toEqual({ kind: 'close', conn })
    expect([socket.readyState, seen]).toEqual([3, ['open', '{"type":"pong"}', 'close 1000']])
  })

  it('keeps two tables apart', async () => {
    const [one, other] = [open(), open()]
    await settled()
    worker().say({ kind: 'opened', conn: connOf(0) })
    worker().say({ kind: 'opened', conn: connOf(1) })
    worker().say({ kind: 'said', conn: connOf(1), text: 'x' })
    expect([one.seen, other.seen]).toEqual([['open'], ['open', 'x']])
  })

  it('closes when the worker dies, and says so if it opens after that', async () => {
    const { seen } = open()
    await settled()
    worker().onerror?.(new ErrorEvent('error'))
    await settled()
    expect(seen).toEqual(['close 1006'])
    const later = open()
    await settled()
    expect(later.seen).toEqual(['close 1006'])
    expect(FakeWorker.all).toHaveLength(1) // only the person starts it again
  })
})

describe('the state of the game', () => {
  const status = () => localStatus.getState()

  it('loads, and is ready', async () => {
    void ask('/api/me')
    await settled()
    expect(status()).toMatchObject({ phase: 'loading', progress: 0, saving: true })
    worker().say({ kind: 'loading', progress: 0.4 })
    expect(status().progress).toBe(0.4)
    worker().say({ kind: 'ready' })
    expect(status()).toMatchObject({ phase: 'ready', progress: 1 })
  })

  it('says when it is not being saved, and when it is again', async () => {
    void ask('/api/me')
    await settled()
    worker().say({ kind: 'saving', ok: false })
    expect(status().saving).toBe(false)
    worker().say({ kind: 'saving', ok: true })
    expect(status().saving).toBe(true)
  })

  it.each([
    ['dies', (w: FakeWorker) => w.onerror?.(new ErrorEvent('error')), 'failed'],
    ['could not load', (w: FakeWorker) => w.say({ kind: 'failed' }), 'failed'],
    ['found a newer save', (w: FakeWorker) => w.say({ kind: 'outdated' }), 'outdated'],
  ] as const)('a worker that %s leaves nobody waiting', async (_, end, phase) => {
    const answer = unwrap(ask('/api/me').then((response) => ({ response, data: 'x' })))
    const caught = answer.catch((error: unknown) => error)
    await settled()
    end(worker())
    expect(await caught).toMatchObject({ code: 'NETWORK' })
    expect(status().phase).toBe(phase)
    expect(worker().ended).toBe(true)
    await expect(ask('/api/me')).rejects.toThrow()
  })

  it('a download that stops is a failure, a slow one is not', async () => {
    const caught = ask('/api/me').catch(() => 'failed')
    await settled()
    for (let n = 1; n <= 5; n += 1) {
      await vi.advanceTimersByTimeAsync(local.STALLED_MS - 1)
      worker().say({ kind: 'loading', progress: n / 10 })
    }
    expect(status().phase).toBe('loading')
    await vi.advanceTimersByTimeAsync(local.STALLED_MS)
    expect(status().phase).toBe('failed')
    expect(await caught).toBe('failed')
  })

  it('once it is ready, it may think for as long as it needs', async () => {
    void ask('/api/me')
    await settled()
    worker().say({ kind: 'ready' })
    await vi.advanceTimersByTimeAsync(local.STALLED_MS * 3)
    expect(status().phase).toBe('ready')
  })

  it('starts again when the person asks, and forgets the one that died', async () => {
    void ask('/api/me').catch(() => null)
    await settled()
    const dead = worker()
    dead.say({ kind: 'failed' })
    status().retry()
    await settled()
    expect(status()).toMatchObject({ phase: 'loading', progress: 0 })
    expect(FakeWorker.all).toHaveLength(2)
    dead.say({ kind: 'ready' })
    expect(status().phase).toBe('loading')
    const answer = ask('/api/me')
    await settled()
    worker().say({ kind: 'answer', id: worker().asked('/api/me').id, status: 200, body: '{}' })
    expect((await answer).status).toBe(200)
  })
})

it('a download in the middle of the game is not the game stalling', async () => {
  vi.useFakeTimers()
  try {
    void ask('/api/me').catch(() => null)
    await vi.advanceTimersByTimeAsync(0)
    worker().say({ kind: 'ready' })
    worker().say({ kind: 'loading', progress: 1 })
    await vi.advanceTimersByTimeAsync(600_000)
    expect(localStatus.getState().phase).toBe('ready')
  } finally {
    vi.useRealTimers()
  }
})

describe('one tab at a time', () => {
  /** navigator.locks, as two tabs share it. */
  function fakeLocks(taken: boolean) {
    let lose: (() => void) | undefined
    const request = vi.fn((_name: string, options: LockOptions, held: (lock: Lock | null) => unknown) => {
      if (taken && !options.steal) return Promise.resolve(held(null))
      return new Promise((_, reject) => {
        lose = () => reject(new DOMException('stolen', 'AbortError'))
        void held({ name: 'curinga', mode: 'exclusive' })
      })
    })
    vi.stubGlobal('navigator', { language: 'en-US', locks: { request }, storage: { persist: vi.fn(async () => true) } })
    return { request, steal: () => lose?.() }
  }

  it('the second does not touch the game, until the person brings it here', async () => {
    const { request } = fakeLocks(true)
    await expect(ask('/api/me')).rejects.toThrow()
    expect(localStatus.getState().phase).toBe('elsewhere')
    expect(FakeWorker.all).toHaveLength(0)
    localStatus.getState().retry()
    await settled()
    expect(request.mock.calls.map(([, options]) => options)).toEqual([{ ifAvailable: true }, { steal: true }])
    expect(FakeWorker.all).toHaveLength(1)
    expect(localStatus.getState().phase).toBe('loading')
  })

  it('the first stops when another takes the game', async () => {
    const { steal } = fakeLocks(false)
    const caught = ask('/api/me').catch(() => 'stopped')
    await settled()
    worker().say({ kind: 'ready' })
    steal()
    expect(await caught).toBe('stopped')
    expect(worker().ended).toBe(true)
    expect(localStatus.getState().phase).toBe('elsewhere')
  })

  it('keeps the game over a failure, and tells the worker its language first', async () => {
    const { request } = fakeLocks(false)
    void ask('/api/me').catch(() => null)
    await settled()
    expect(worker().told[0]).toEqual({ kind: 'start', base: 'http://localhost:3000/', locale: 'en' })
    expect(worker().told[1]).toMatchObject({ kind: 'request', path: '/api/me' })
    worker().say({ kind: 'failed' })
    localStatus.getState().retry()
    await settled()
    expect(request).toHaveBeenCalledOnce()
    expect(FakeWorker.all).toHaveLength(2)
  })

  it('asks the browser to keep the save when there is something to lose', async () => {
    fakeLocks(false)
    void ask('/api/me').catch(() => null)
    await settled()
    expect(navigator.storage.persist).not.toHaveBeenCalled()
    void ask('/api/runs', { method: 'POST', body: '{}' }).catch(() => null)
    await settled()
    expect(navigator.storage.persist).toHaveBeenCalledOnce()
  })
})
