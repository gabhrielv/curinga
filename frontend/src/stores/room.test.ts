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
    vi.restoreAllMocks()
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

  it('ignores a malformed frame and keeps applying the next ones', () => {
    const socket = connected()
    socket.receiveRaw('{not json')
    socket.receive(view(2))
    expect(useRoomStore.getState().match?.version).toBe(2)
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

  it('waits longer after each failed attempt, with jitter between half and all of the step', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0) // shortest jitter: half of each step
    connected().drop()
    vi.advanceTimersByTime(249)
    expect(FakeSocket.instances).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(FakeSocket.instances).toHaveLength(2)
    FakeSocket.instances[1]!.drop() // never opened
    vi.advanceTimersByTime(499)
    expect(FakeSocket.instances).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(FakeSocket.instances).toHaveLength(3)
  })

  it('spreads clients out: a different draw waits a different time', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.9)
    connected().drop()
    vi.advanceTimersByTime(250)
    expect(FakeSocket.instances).toHaveLength(1)
    vi.advanceTimersByTime(225) // 500 x (0.5 + 0.9 / 2) = 475
    expect(FakeSocket.instances).toHaveLength(2)
  })

  it('restarts the backoff only after a connection stayed open for a while', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    connected().drop()
    vi.advanceTimersByTime(250)
    FakeSocket.instances[1]!.open()
    vi.advanceTimersByTime(1000) // opened, but dropped again soon: not healthy
    FakeSocket.instances[1]!.drop()
    vi.advanceTimersByTime(499)
    expect(FakeSocket.instances).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(FakeSocket.instances).toHaveLength(3)
    FakeSocket.instances[2]!.open()
    vi.advanceTimersByTime(5000) // healthy: the next drop starts from the first step again
    FakeSocket.instances[2]!.drop()
    vi.advanceTimersByTime(250)
    expect(FakeSocket.instances).toHaveLength(4)
  })

  it('gives up after 3 attempts in a row that never open (a refused handshake is a plain 1006)', () => {
    useRoomStore.getState().connect('tok', factory)
    for (let i = 0; i < 3; i += 1) {
      FakeSocket.instances[i]!.drop(1006)
      vi.advanceTimersByTime(10_000)
    }
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.instances).toHaveLength(3)
    expect(useRoomStore.getState()).toMatchObject({ status: 'unreachable', closeCode: 1006 })
  })

  it('opens no new socket when the page leaves in the middle of a reconnect', () => {
    connected().drop()
    expect(useRoomStore.getState().status).toBe('reconnecting')
    useRoomStore.getState().disconnect()
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.instances).toHaveLength(1)
    expect(useRoomStore.getState().status).toBe('idle')
  })

  it('gives up on a foreign origin (4403)', () => {
    connected().drop(4403)
    vi.advanceTimersByTime(10_000)
    expect(FakeSocket.instances).toHaveLength(1)
    expect(useRoomStore.getState()).toMatchObject({ status: 'closed', closeCode: 4403 })
  })
})
