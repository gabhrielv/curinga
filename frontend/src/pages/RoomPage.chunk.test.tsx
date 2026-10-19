import { act, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import chessViews from '../games/chess/fixtures/views.json'
import { useRoomStore } from '../stores/room'
import { me, mockApi } from '../test/api'
import { FakeSocket } from '../test/fakeSocket'
import { renderApp } from '../test/renderApp'

// the chess table's chunk does not arrive (a deploy replaced it, a bad network)
vi.mock('../games/chess/ChessTable', () => { throw new Error('Failed to fetch dynamically imported module') })

const TOKEN = 'T'.repeat(43)
const ME = me()

beforeEach(() => {
  FakeSocket.instances = []
  vi.stubGlobal('WebSocket', FakeSocket)
  mockApi({ 'GET /api/me': ME })
})
afterEach(() => {
  act(() => useRoomStore.getState().disconnect())
  vi.unstubAllGlobals()
})

// Found in review (18/10/2026): a chess table that failed to load took the room down to the
// router's error page, its stack trace on screen.
it('offers a reload when the chess table cannot load', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    renderApp(`/r/${TOKEN}`)
    await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
    const socket = FakeSocket.instances[0]!
    act(() => socket.open())
    const seats = [
      { kind: 'user', name: 'ana_1', user_id: ME.id, connected: true, bot_controlled: false },
      { kind: 'bot', name: 'Bot', user_id: null, connected: true, bot_controlled: false },
    ]
    const config = { game: 'chess', seats: 2, events_mode: 'random', chosen_events: [], clock: '10+5', ai_level: 'club' }
    act(() => socket.receive({ type: 'room_state', room: {
      id: 'room-1', game: 'chess', host_id: ME.id, closed: false, config,
      lobby: [{ user_id: ME.id, name: 'ana_1', connected: true }, null], members: [{ user_id: ME.id, name: 'ana_1' }],
      match: { id: 'm1', commit: 'ab', version: 1, finished: false, seats },
    } }))
    const view = (chessViews as unknown as Record<string, { views: unknown[] }>).opening!.views[0]
    act(() => socket.receive({ type: 'match_view', match_id: 'm1', version: 1, seat: 0, deadlines: {}, view }))
    expect(await screen.findByRole('alert')).toHaveTextContent('A mesa não carregou.')
    expect(screen.getByRole('button', { name: 'Recarregar' })).toBeInTheDocument()
  } finally { quiet.mockRestore() }
})
