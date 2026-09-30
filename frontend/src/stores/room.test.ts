import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeSocket } from '../test/fakeSocket'
import { useRoomStore } from './room'

const factory = (url: string) => new FakeSocket(url)

const view = (version: number, matchId = 'm1', deadlines: Record<string, number> = { '0': 20 }) => ({
  type: 'match_view', match_id: matchId, version, seat: 0, deadlines,
  view: { game: 'blackjack', phase: 'betting', you: { seat: 0, legal: ['bet'] } },
})

function connected(token = 'tok'): FakeSocket {
  useRoomStore.getState().connect(token, factory)
  const socket = FakeSocket.instances.at(-1)!
  socket.open()
  return socket
}

describe('room store', () => {
  beforeEach(() => {
    FakeSocket.instances = []
    vi.useFakeTimers()
  })
  afterEach(() => {
    useRoomStore.getState().disconnect()
    vi.useRealTimers()
  })

  it('joins the room on open and tracks room state and views', () => {
    const socket = connected('tok-123')
    expect(socket.sent[0]).toEqual({ type: 'join_room', token: 'tok-123' })
    socket.receive({ type: 'room_state', room: { id: 'r1', lobby: [] } })
    socket.receive(view(3))
    expect(useRoomStore.getState().room?.id).toBe('r1')
    expect(useRoomStore.getState().match?.version).toBe(3)
    expect(useRoomStore.getState().match?.deadlines['0']).toBeGreaterThan(Date.now() + 19_000)
  })

  it('turns the seconds left of each seat into local deadlines at receipt', () => {
    vi.setSystemTime(1_000_000)
    const socket = connected()
    socket.receive(view(1, 'm1', { '0': 20, '2': 4.5 }))
    expect(useRoomStore.getState().match?.deadlines).toEqual({ '0': 1_020_000, '2': 1_004_500 })
  })

  it('ignores out-of-order older views', () => {
    const socket = connected()
    socket.receive(view(5))
    socket.receive(view(4))
    expect(useRoomStore.getState().match?.version).toBe(5)
  })

  it('sends intents with the last seen version', () => {
    const socket = connected()
    socket.receive(view(7))
    useRoomStore.getState().act({ kind: 'bet', amount: 20 })
    expect(socket.sent.at(-1)).toEqual({ type: 'intent', match_id: 'm1', expected_version: 7, action: { kind: 'bet', amount: 20 } })
  })

  it('reports NETWORK instead of silently dropping an intent while disconnected', () => {
    const socket = connected()
    socket.receive(view(7))
    socket.drop()
    useRoomStore.getState().act({ kind: 'hit' })
    expect(socket.sent.at(-1)).toEqual({ type: 'join_room', token: 'tok' })
    expect(useRoomStore.getState().lastError?.code).toBe('NETWORK')
  })

  it('stores envelope errors', () => {
    const socket = connected()
    socket.receive({ type: 'error', error: { STALE_ACTION: { message: 'stale' } } })
    expect(useRoomStore.getState().lastError).toEqual({ code: 'STALE_ACTION', message: 'stale' })
  })

  it('forgets the previous result when the rematch starts', () => {
    const socket = connected()
    socket.receive(view(9, 'm1'))
    socket.receive({ type: 'match_over', match_id: 'm1', result: { winners: [0], scores: {}, seats: [], data: {} }, seed: 'ab', commit: 'cd', replay_url: '/replay/m1' })
    expect(useRoomStore.getState().over?.replayUrl).toBe('/replay/m1')
    socket.receive(view(0, 'm2'))
    expect(useRoomStore.getState().over).toBeNull()
    expect(useRoomStore.getState().match?.id).toBe('m2')
  })

  it('reconnects with backoff and re-joins, but not after 4401', () => {
    useRoomStore.getState().connect('tok', factory)
    FakeSocket.instances[0]!.open()
    FakeSocket.instances[0]!.drop()
    expect(useRoomStore.getState().status).toBe('reconnecting')
    vi.advanceTimersByTime(600)
    const second = FakeSocket.instances[1]!
    second.open()
    expect(second.sent[0]).toEqual({ type: 'join_room', token: 'tok' })
    second.drop(4401)
    vi.advanceTimersByTime(10_000)
    expect(FakeSocket.instances).toHaveLength(2)
    expect(useRoomStore.getState().closeCode).toBe(4401)
  })

  it('waits longer after each failed attempt', () => {
    connected().drop()
    vi.advanceTimersByTime(499)
    expect(FakeSocket.instances).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(FakeSocket.instances).toHaveLength(2)
    FakeSocket.instances[1]!.drop() // never opened
    vi.advanceTimersByTime(999)
    expect(FakeSocket.instances).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(FakeSocket.instances).toHaveLength(3)
  })

  it('gives up on a foreign origin (4403)', () => {
    connected().drop(4403)
    vi.advanceTimersByTime(10_000)
    expect(FakeSocket.instances).toHaveLength(1)
    expect(useRoomStore.getState()).toMatchObject({ status: 'closed', closeCode: 4403 })
  })
})
