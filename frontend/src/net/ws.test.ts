import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeSocket } from '../test/fakeSocket'
import type { ClientMessage } from './protocol'
import { RoomSocket } from './ws'

describe('the first thing a socket says', () => {
  beforeEach(() => { FakeSocket.instances = []; vi.useFakeTimers() })
  afterEach(() => vi.useRealTimers())

  it.each<ClientMessage>([{ type: 'join_room', token: 'tok-123' }, { type: 'join_run' }])('is $type, and again on every reconnect', (hello) => {
    const socket = new RoomSocket({ url: 'ws://x/ws', hello, factory: (url) => new FakeSocket(url), onMessage: () => {}, onStatus: () => {} })
    socket.connect()
    FakeSocket.instances[0]!.open()
    expect(FakeSocket.instances[0]!.sent).toEqual([hello])
    FakeSocket.instances[0]!.drop()
    vi.advanceTimersByTime(1000)
    FakeSocket.instances[1]!.open()
    expect(FakeSocket.instances[1]!.sent).toEqual([hello])
    socket.close()
  })
})
