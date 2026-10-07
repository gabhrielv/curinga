import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRewardStore } from '../rewards/store'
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
    useRewardStore.getState().reset()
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

  it('marks a seat a bot is playing for a player who dropped', async () => {
    renderApp(`/r/${TOKEN}`)
    await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
    const socket = FakeSocket.instances[0]!
    act(() => socket.open())
    const seats = [
      { kind: 'user', name: 'ana_1', user_id: ME.id, connected: true, bot_controlled: false },
      { kind: 'user', name: 'bia_2', user_id: 'u2', connected: false, bot_controlled: true },
    ]
    act(() => socket.receive(roomState({ match: { id: 'm1', commit: 'ab', version: 3, finished: false, seats } })))
    act(() => socket.receive({
      type: 'match_view', match_id: 'm1', version: 3, seat: 0, deadlines: {},
      view: {
        game: 'blackjack', phase: 'betting', round: 2, total_rounds: 10, target: 21, dealer_threshold: 17, min_bet: 10, max_bet: 500,
        dealer: { cards: [], hidden: 0, total: null }, turn: null, events: { active: [], pending: [] },
        draft: { enabled: false, stake: null }, shoe_remaining: 300, last_round: null, you: null,
        seats: [0, 1].map((seat) => ({ seat, chips: 1000, eliminated: false, bet: null, hands: [], insurance_uses: 0,
          chaos_hand_size: 0, chaos_hand: null, pending_discard: false })),
      },
    }))
    expect(await screen.findByRole('region', { name: 'bia_2 (bot jogando)' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'ana_1' })).toBeInTheDocument()
  })

  describe('when the match ends', () => {
    const seats = [
      { kind: 'user', name: 'ana_1', user_id: ME.id, connected: true, bot_controlled: false },
      { kind: 'bot', name: 'Bot 2', user_id: null, connected: true, bot_controlled: false },
    ]
    const over = (winners: number[]) => ({
      type: 'match_over', match_id: 'm1', seed: '00', commit: 'ab', replay_url: '/replay/0b0f7a2e-1d3c-4e5f-8a9b-0c1d2e3f4a5b',
      result: { winners, scores: { '0': 1200, '1': 800 }, seats: ['ana_1', 'Bot 2'], data: {} },
    })
    async function finishedRoom() {
      renderApp(`/r/${TOKEN}`)
      await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
      const socket = FakeSocket.instances[0]!
      act(() => socket.open())
      act(() => socket.receive(roomState({ match: { id: 'm1', commit: 'ab', version: 9, finished: true, seats } })))
      return socket
    }

    it('crowns a winner on the victory screen, over the podium, until Continuar', async () => {
      const socket = await finishedRoom()
      act(() => socket.receive(over([0])))
      expect(await screen.findByRole('dialog', { name: 'Vitória' })).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.getByRole('heading', { name: 'Pódio' })).toBeInTheDocument()
      const rows = screen.getAllByRole('listitem')
      expect(rows.find((row) => row.textContent?.includes('ana_1'))).toHaveTextContent('Vencedor')
      expect(rows.find((row) => row.textContent?.includes('Bot 2'))).not.toHaveTextContent('Vencedor')
    })

    it('shows only the podium to players who did not win', async () => {
      const socket = await finishedRoom()
      act(() => socket.receive(over([1])))
      expect(await screen.findByRole('heading', { name: 'Pódio' })).toBeInTheDocument()
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('names poker bots by their personality on the podium', async () => {
      renderApp(`/r/${TOKEN}`)
      await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
      const socket = FakeSocket.instances[0]!
      act(() => socket.open())
      const poker = [seats[0], { ...seats[1], bot_style: 'maniac' }]
      act(() => socket.receive(roomState({ match: { id: 'm1', commit: 'ab', version: 9, finished: true, seats: poker } })))
      act(() => socket.receive(over([1])))
      expect(await screen.findByRole('heading', { name: 'Pódio' })).toBeInTheDocument()
      expect(screen.getAllByTestId('podium-name').map((n) => n.textContent)).toEqual(['ana_1', 'O Maníaco'])
    })

    it('waits for the last round to finish staging', async () => {
      const socket = await finishedRoom()
      act(() => useRewardStore.getState().setBusy(true))
      act(() => socket.receive(over([0])))
      expect(await screen.findByRole('heading', { name: 'Pódio' })).toBeInTheDocument()
      expect(screen.queryByRole('dialog')).toBeNull()
      act(() => useRewardStore.getState().setBusy(false))
      expect(await screen.findByRole('dialog', { name: 'Vitória' })).toBeInTheDocument()
    })
  })
})
