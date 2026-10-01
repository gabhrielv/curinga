import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRoomStore } from '../stores/room'
import { me, mockApi } from '../test/api'
import { FakeSocket } from '../test/fakeSocket'
import { renderApp } from '../test/renderApp'

const TOKEN = 'T'.repeat(43)
const ME = me()

function roomState(overrides: Record<string, unknown> = {}) {
  return {
    type: 'room_state',
    room: {
      id: 'room-1', game: 'blackjack', host_id: ME.id, closed: false,
      config: { game: 'blackjack', seats: 2, total_rounds: 10, events_mode: 'random', chosen_events: [], fill_with_bots: true },
      lobby: [{ user_id: ME.id, name: 'ana_1', connected: true }, null],
      members: [{ user_id: ME.id, name: 'ana_1' }],
      match: null,
      ...overrides,
    },
  }
}

describe('RoomPage', () => {
  beforeEach(() => {
    FakeSocket.instances = []
    vi.stubGlobal('WebSocket', FakeSocket)
    mockApi({ 'GET /api/me': ME })
  })
  afterEach(() => {
    act(() => useRoomStore.getState().disconnect())
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('refuses a malformed room link without opening a socket', async () => {
    renderApp('/r/..')
    expect(await screen.findByRole('heading', { name: 'Link de sala inválido' })).toBeInTheDocument()
    expect(FakeSocket.instances).toHaveLength(0)
  })

  it('joins the room and shows the lobby with the share link', async () => {
    renderApp(`/r/${TOKEN}`)
    await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
    const socket = FakeSocket.instances[0]!
    act(() => socket.open())
    expect(socket.sent).toContainEqual({ type: 'join_room', token: TOKEN })
    act(() => socket.receive(roomState()))
    expect(await screen.findByRole('button', { name: 'Começar' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Link da sala' })).toHaveValue(`${window.location.origin}/r/${TOKEN}`)
  })

  it('says when the table cannot be reached and retries on demand', async () => {
    renderApp(`/r/${TOKEN}`)
    await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
    act(() => useRoomStore.setState({ status: 'unreachable' }))
    const retry = await screen.findByRole('button', { name: 'Tentar de novo' })
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível conectar à mesa')
    await userEvent.click(retry)
    expect(FakeSocket.instances.length).toBeGreaterThan(1)
  })

  it('links the replay only when the server sent a replay path of this site', async () => {
    renderApp(`/r/${TOKEN}`)
    await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
    const socket = FakeSocket.instances[0]!
    act(() => socket.open())
    act(() => socket.receive(roomState()))
    const over = (replay_url: string) => ({
      type: 'match_over', match_id: 'm1', seed: '00', commit: 'ab', replay_url,
      result: { winners: [0], scores: { '0': 1200, '1': 800 }, seats: ['ana_1', 'Bot 2'], data: {} },
    })
    act(() => socket.receive(over('https://evil.example/steal')))
    expect(await screen.findByRole('heading', { name: 'Pódio' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ver replay' })).toBeNull()
    act(() => socket.receive(over('/replay/0b0f7a2e-1d3c-4e5f-8a9b-0c1d2e3f4a5b')))
    expect(await screen.findByRole('link', { name: 'Ver replay' })).toHaveAttribute(
      'href', '/replay/0b0f7a2e-1d3c-4e5f-8a9b-0c1d2e3f4a5b',
    )
  })

  it('asks before closing the room', async () => {
    renderApp(`/r/${TOKEN}`)
    await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
    const socket = FakeSocket.instances[0]!
    act(() => socket.open())
    act(() => socket.receive(roomState()))
    await userEvent.click(await screen.findByRole('button', { name: 'Encerrar sala' }))
    expect(socket.sent).not.toContainEqual({ type: 'close_room' })
    await userEvent.click(screen.getByRole('button', { name: 'Sim, encerrar' }))
    expect(socket.sent).toContainEqual({ type: 'close_room' })
  })

  it('dismisses an error with a real button', async () => {
    renderApp(`/r/${TOKEN}`)
    await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
    const socket = FakeSocket.instances[0]!
    act(() => socket.open())
    act(() => socket.receive(roomState()))
    act(() => socket.receive({ type: 'error', error: { SEAT_TAKEN: { message: 'x' } } }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Essa cadeira já está ocupada.')
    await userEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
