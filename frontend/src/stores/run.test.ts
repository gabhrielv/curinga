import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RunView } from '../net/protocol'
import fixtures from '../run/dev/fixtures.json'
import { FakeSocket } from '../test/fakeSocket'
import { useRunStore } from './run'

const views = fixtures.views as unknown as Record<string, RunView>
const store = () => useRunStore.getState()

const runView = (version: number, view = views.map!, id = 'r1') => ({ type: 'run_view', run: { id, version, commit: 'c0', view } })
const fightView = (version: number, id = 'm1') => ({
  type: 'match_view', match_id: id, version, seat: 0, deadlines: {}, clock_started_at: null,
  view: { game: 'blackjack', phase: 'betting', you: { seat: 0, legal: ['bet'] } },
})

function connected(): FakeSocket {
  store().connect((url) => new FakeSocket(url))
  const socket = FakeSocket.instances.at(-1)!
  socket.open()
  return socket
}

describe('run store', () => {
  beforeEach(() => {
    FakeSocket.instances = []
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  })
  afterEach(() => {
    store().disconnect()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('joins the run of the account and shows what the server sends', () => {
    const socket = connected()
    expect(socket.sent).toEqual([{ type: 'join_run' }])
    socket.receive(runView(3))
    expect(store().run).toEqual({ id: 'r1', version: 3, commit: 'c0', view: views.map })
  })

  it('keeps the newest version when messages arrive out of order', () => {
    const socket = connected()
    socket.receive(runView(5, views.shop))
    socket.receive(runView(4, views.map))
    expect(store().run?.view.phase).toBe('shop')
  })

  it('takes another run whatever its version', () => {
    const socket = connected()
    socket.receive(runView(40))
    socket.receive(runView(0, views.blessing, 'r2'))
    expect(store().run).toMatchObject({ id: 'r2', version: 0 })
  })

  it('sends a decision with the last seen version, and waits for the answer', () => {
    const socket = connected()
    socket.receive(runView(7))
    store().act({ kind: 'go', stop: '1-0' })
    expect(socket.sent.at(-1)).toEqual({ type: 'run_action', expected_version: 7, action: { kind: 'go', stop: '1-0' } })
    expect(store().waiting).toBe(true)
    store().act({ kind: 'go', stop: '1-1' }) // a second tap before the answer
    expect(socket.sent).toHaveLength(2)
    socket.receive(runView(8))
    expect(store().waiting).toBe(false)
  })

  it('says why a decision was refused, and stops waiting', () => {
    const socket = connected()
    socket.receive(runView(7))
    store().act({ kind: 'go', stop: '9-9' })
    socket.receive({ type: 'error', error: { ILLEGAL_ACTION: { message: 'no' } } })
    expect(store()).toMatchObject({ waiting: false, lastError: { code: 'ILLEGAL_ACTION' } })
    store().act({ kind: 'go', stop: '1-0' })
    expect(store()).toMatchObject({ waiting: true, lastError: null })
  })

  it('does not wait for an answer that cannot come', () => {
    const socket = connected()
    socket.receive(runView(7))
    store().act({ kind: 'go', stop: '1-0' })
    socket.drop()
    expect(store().waiting).toBe(false)
    store().act({ kind: 'go', stop: '1-0' })
    expect(store()).toMatchObject({ waiting: false, lastError: { code: 'NETWORK' } })
  })

  it('plays a fight, whose first view answers the decision that opened it', () => {
    const socket = connected()
    socket.receive(runView(7))
    store().act({ kind: 'go', stop: '1-0' })
    socket.receive(fightView(1))
    expect(store()).toMatchObject({ waiting: false, fight: { id: 'm1', version: 1 } })
    store().play({ kind: 'bet', amount: 100 })
    expect(socket.sent.at(-1)).toEqual({ type: 'intent', match_id: 'm1', expected_version: 1, action: { kind: 'bet', amount: 100 } })
    socket.receive(fightView(3))
    socket.receive(fightView(2))
    expect(store().fight?.version).toBe(3)
  })

  it('keeps the end of a fight until the next one begins', () => {
    const socket = connected()
    socket.receive(fightView(9))
    socket.receive({ type: 'match_over', match_id: 'm1', result: {}, seed: 's', commit: 'c' })
    socket.receive(runView(8))
    expect(store()).toMatchObject({ fight: { id: 'm1' }, fightOver: { matchId: 'm1' } })
    socket.receive(fightView(0, 'm2'))
    expect(store()).toMatchObject({ fight: { id: 'm2', version: 0 }, fightOver: null })
  })

  it('tells the end of the run with its seed', () => {
    const socket = connected()
    socket.receive(runView(7, views.over))
    socket.receive({ type: 'run_over', result: { won: false, act: 2, floor: 5, debt: 51000 }, seed: 'ab', commit: 'c0' })
    expect(store().over).toEqual({ result: { won: false, act: 2, floor: 5, debt: 51000 }, seed: 'ab', commit: 'c0' })
  })

  it('starts clean every time it connects', () => {
    const socket = connected()
    socket.receive(runView(7))
    socket.receive(fightView(1))
    store().disconnect()
    expect(store()).toMatchObject({ status: 'idle', run: null, fight: null, over: null, waiting: false })
  })
})
