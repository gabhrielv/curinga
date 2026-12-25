import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PHONE } from '../design/phone'
import chessViews from '../games/chess/fixtures/views.json'
import { ChessScene } from '../games/chess/scene/Scene'
import { TableController } from '../games/chess/scene/sync'
import { useRewardStore } from '../rewards/store'
import { useRoomStore } from '../stores/room'
import { me, mockApi } from '../test/api'
import { FakeSocket } from '../test/fakeSocket'
import { renderApp } from '../test/renderApp'

// The 21's engine table draws on the kit's stand-in renderer here; whether the phone has WebGL 2 is the test's.
const gl = vi.hoisted(() => ({ ok: true }))
vi.mock('../design/webgl', () => ({ hasWebGL2: () => gl.ok }))
vi.mock('../games/kit/render/Renderer', async () => {
  const { StubRenderer } = await import('../games/kit/scene/standin')
  return { TableRenderer: class extends StubRenderer { init() { return Promise.resolve() } setLight() {} } }
})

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

  it('checks the revealed seed against the commitment on the podium', async () => {
    renderApp(`/r/${TOKEN}`)
    await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
    const socket = FakeSocket.instances[0]!
    act(() => socket.open())
    act(() => socket.receive(roomState()))
    // SHA-256(16 zero bytes || "match-1"), as the backend commits it.
    const commit = '4b18f951572b27117c9b0b227b27e84abead9eed760bde02ad1dcbdbc0afa75a'
    const over = (match_id: string, seed: string) => ({
      type: 'match_over', match_id, seed, commit,
      result: { winners: [1], scores: { '0': 800, '1': 1200 }, seats: ['ana_1', 'Bot 2'], data: {} },
    })
    act(() => socket.receive(over('match-1', '00'.repeat(16))))
    expect(await screen.findByRole('heading', { name: 'Pódio' })).toBeInTheDocument()
    expect(await screen.findByText('✓ Partida verificada')).toBeInTheDocument()
    expect(screen.getByText(commit)).toBeInTheDocument()
    act(() => socket.receive(over('match-2', '00'.repeat(16))))
    expect(await screen.findByText('✗ A seed NÃO confere com o compromisso')).toBeInTheDocument()
  })

  it('keeps a member without a seat in the lobby while a match runs: there are no spectators', async () => {
    renderApp(`/r/${TOKEN}`)
    await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
    const socket = FakeSocket.instances[0]!
    act(() => socket.open())
    const seats = [
      { kind: 'user', name: 'bia_2', user_id: 'u2', connected: true, bot_controlled: false },
      { kind: 'bot', name: 'Bot 2', user_id: null, connected: true, bot_controlled: false },
    ]
    act(() => socket.receive(roomState({
      host_id: 'u2',
      lobby: [{ user_id: 'u2', name: 'bia_2', connected: true }, null],
      members: [{ user_id: 'u2', name: 'bia_2' }, { user_id: ME.id, name: 'ana_1' }],
      match: { id: 'm1', commit: 'ab', version: 3, finished: false, seats },
    })))
    expect(await screen.findByRole('status')).toHaveTextContent('Partida em andamento: você entra na próxima.')
    expect(screen.queryByRole('button', { name: 'Sentar' })).toBeNull()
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
        game: 'blackjack', phase: 'betting', round: 2, total_rounds: 10, target: 21, dealer_threshold: 17, min_bet: 10,
        dealer: { cards: [], hidden: 0, total: null }, turn: null, events: { active: [] }, plays: [],
        draft: { enabled: false, stake: null }, shoe_remaining: 300, last_round: null, you: null,
        seats: [0, 1].map((seat) => ({ seat, chips: 1000, eliminated: false, bet: null, hands: [],
          chaos_hand_size: 0, chaos_hand: null, pending_discard: false })),
      },
    }))
    expect(await screen.findByRole('region', { name: 'bia_2 (bot jogando)' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'ana_1' })).toBeInTheDocument()
  })

  describe('the pause', () => {
    const seats = [
      { kind: 'user', name: 'ana_1', user_id: ME.id, connected: true, bot_controlled: false },
      { kind: 'user', name: 'bia_2', user_id: 'u2', connected: true, bot_controlled: false },
    ]
    const view = (deadlines: Record<string, number> = {}) => ({
      type: 'match_view', match_id: 'm1', version: 3, seat: 0, deadlines,
      view: {
        game: 'blackjack', phase: 'betting', round: 2, total_rounds: 10, target: 21, dealer_threshold: 17, min_bet: 10,
        dealer: { cards: [], hidden: 0, total: null }, turn: null, events: { active: [] }, plays: [],
        draft: { enabled: false, stake: null }, shoe_remaining: 300, last_round: null,
        you: { seat: 0, chaos_hand: [], legal: ['bet'], playable_cards: [], bet_limits: { min: 10, max: 1000 } },
        seats: [0, 1].map((seat) => ({ seat, chips: 1000, eliminated: false, bet: null, hands: [],
          chaos_hand_size: 0, chaos_hand: null, pending_discard: false })),
      },
    })
    async function playing(paused: unknown = null) {
      renderApp(`/r/${TOKEN}`)
      await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
      const socket = FakeSocket.instances[0]!
      act(() => socket.open())
      act(() => socket.receive(roomState({ paused, match: { id: 'm1', commit: 'ab', version: 3, finished: false, seats } })))
      act(() => socket.receive(view({ '0': 18 })))
      return socket
    }

    it('pauses from a button on the table, or with the P key', async () => {
      const socket = await playing()
      await userEvent.click(await screen.findByRole('button', { name: 'Pausar' }))
      expect(socket.sent).toContainEqual({ type: 'pause_match' })
      socket.sent.length = 0
      await userEvent.keyboard('p')
      expect(socket.sent).toContainEqual({ type: 'pause_match' })
    })

    it('veils the table while paused, says who paused, and resumes on Continuar or P', async () => {
      const socket = await playing({ by: ME.id, name: 'ana_1', resume_in: null })
      const veil = await screen.findByRole('dialog', { name: 'Pausado' })
      expect(veil).toHaveTextContent('Você pausou. Os relógios pararam.')
      expect(screen.queryByRole('button', { name: 'Pausar' })).toBeNull()
      await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
      expect(socket.sent).toContainEqual({ type: 'resume_match' })
      socket.sent.length = 0
      await userEvent.keyboard('p')
      expect(socket.sent).toContainEqual({ type: 'resume_match' })
    })

    it('with friends, counts down to the table resuming on its own', async () => {
      await playing({ by: 'u2', name: 'bia_2', resume_in: 90 })
      const veil = await screen.findByRole('dialog', { name: 'Pausado' })
      expect(veil).toHaveTextContent('bia_2 pausou.')
      expect(veil).toHaveTextContent('A mesa volta sozinha em 1:30.')
    })

    it('freezes the clocks while paused', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      await playing({ by: ME.id, name: 'ana_1', resume_in: null })
      const timer = await screen.findByRole('timer')
      const shown = timer.textContent
      act(() => vi.advanceTimersByTime(5000))
      expect(screen.getByRole('timer').textContent).toBe(shown)
    })
  })

  describe('when the match ends', () => {
    const seats = [
      { kind: 'user', name: 'ana_1', user_id: ME.id, connected: true, bot_controlled: false },
      { kind: 'bot', name: 'Bot 2', user_id: null, connected: true, bot_controlled: false },
    ]
    const over = (winners: number[]) => ({
      type: 'match_over', match_id: 'm1', seed: '00', commit: 'ab',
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

  describe('the 21 on a phone', () => {
    const seats = [
      { kind: 'user', name: 'ana_1', user_id: ME.id, connected: true, bot_controlled: false },
      { kind: 'bot', name: 'Bot 2', user_id: null, connected: true, bot_controlled: false },
    ]
    const view = {
      type: 'match_view', match_id: 'm1', version: 3, seat: 0, deadlines: { '0': 18 },
      view: {
        game: 'blackjack', phase: 'betting', round: 2, total_rounds: 10, target: 21, dealer_threshold: 17, min_bet: 10,
        dealer: { cards: [], hidden: 0, total: null, peeked: false }, turn: null, events: { active: [] }, plays: [],
        draft: { enabled: false, stake: null }, shoe_remaining: 300, last_round: null,
        you: { seat: 0, chaos_hand: [], legal: ['bet'], playable_cards: [], bet_limits: { min: 10, max: 1000 } },
        seats: [0, 1].map((seat) => ({ seat, chips: 1000, eliminated: false, bet: null, hands: [],
          chaos_hand_size: 0, chaos_hand: null, pending_discard: false })),
      },
    }
    beforeEach(() => { gl.ok = true })
    /** A screen that answers the phone's query, and turns. */
    function screenOf(phone: boolean) {
      let on = phone
      const heard = new Set<() => void>()
      vi.stubGlobal('matchMedia', (query: string) => ({
        media: query, get matches() { return query === PHONE && on },
        addEventListener: (_: string, f: () => void) => heard.add(f), removeEventListener: (_: string, f: () => void) => heard.delete(f),
      }))
      return { turn(to: boolean) { on = to; act(() => { for (const f of heard) f() }) } }
    }
    async function playing21() {
      const before = FakeSocket.instances.length
      const r = renderApp(`/r/${TOKEN}`)
      await waitFor(() => expect(FakeSocket.instances.length).toBeGreaterThan(before))
      const socket = FakeSocket.instances.at(-1)!
      act(() => socket.open())
      act(() => socket.receive(roomState({ match: { id: 'm1', commit: 'ab', version: 3, finished: false, seats } })))
      act(() => socket.receive(view))
      return { socket, router: r }
    }

    it('the engine table loads lazily, and the podium runs in kit mode after it', async () => {
      screenOf(true)
      const { socket } = await playing21()
      // the table's code is still on its way: the room's veil stands for it (this test runs first, before
      // any other test has loaded the table's chunk)
      expect(screen.queryByRole('region', { name: 'Mesa de 21' })).toBeNull()
      expect(screen.getByRole('status')).toHaveTextContent('Preparando a mesa')
      // the first import of the table is slow on a busy machine
      await screen.findByText('Rodada 2 de 10', undefined, { timeout: 15_000 })
      act(() => socket.receive({ ...view, version: 4, view: { ...view.view, phase: 'over', you: { ...view.view.you, legal: [] } } }))
      act(() => socket.receive(roomState({ match: { id: 'm1', commit: 'ab', version: 9, finished: true, seats } })))
      act(() => socket.receive({ type: 'match_over', match_id: 'm1', seed: '00', commit: 'ab', result: { winners: [0], scores: { '0': 1200, '1': 800 }, seats: ['ana_1', 'Bot 2'], data: {} } }))
      expect(await screen.findByRole('dialog', { name: 'Vitória' })).toBeInTheDocument()
      expect(screen.queryByTestId('victory-aura')).toBeNull()
      // after the end the table stays until its player goes back to the room
      await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Voltar à sala' }))
      expect(screen.queryByText('Rodada 2 de 10')).toBeNull()
      expect(screen.getByRole('heading', { name: 'Pódio' })).toBeInTheDocument()
    }, 20_000)

    it('RoomPage plays the 21 on the engine table on a phone with WebGL 2, and on today\'s table on the desktop or without WebGL 2', async () => {
      for (const [phone, ok, engine] of [[true, true, true], [false, true, false], [true, false, false]] as const) {
        screenOf(phone)
        gl.ok = ok
        await playing21()
        if (engine) {
          expect(await screen.findByText('Rodada 2 de 10')).toBeInTheDocument()
          expect(screen.queryByText('Rodada 2/10')).toBeNull()
        } else {
          expect(await screen.findByText('Rodada 2/10')).toBeInTheDocument()
          expect(screen.queryByText('Rodada 2 de 10')).toBeNull()
        }
        act(() => useRoomStore.getState().disconnect())
        cleanup()
      }
    })

    it('swaps tables when the phone turns, and the new one shows the current round; chips in the circle go back to the balance', async () => {
      const phone = screenOf(true)
      const { socket } = await playing21()
      await screen.findByText('Rodada 2 de 10')
      await userEvent.click(await screen.findByTestId('key-target-tray-25'))
      expect(screen.getByLabelText('Seu saldo')).toHaveTextContent('975')
      phone.turn(false)
      expect(await screen.findByText('Rodada 2/10')).toBeInTheDocument()
      expect(screen.queryByText('Rodada 2 de 10')).toBeNull()
      phone.turn(true)
      expect(await screen.findByText('Rodada 2 de 10')).toBeInTheDocument()
      await waitFor(() => expect(screen.getByLabelText('Seu saldo')).toHaveTextContent('1.000'))
      expect(socket.sent.filter((m) => (m as { type: string }).type === 'action')).toEqual([])
    })

  })

  describe('a chess match', () => {
    const seats = [
      { kind: 'user', name: 'ana_1', user_id: ME.id, connected: true, bot_controlled: false },
      { kind: 'bot', name: 'Bot', user_id: null, connected: true, bot_controlled: false },
    ]
    const config = { game: 'chess', seats: 2, events_mode: 'random', chosen_events: [], clock: '10+5', ai_level: 'club' }
    const views = chessViews as unknown as Record<string, { views: unknown[] }>
    const matchView = (view: unknown, version = 1) => ({ type: 'match_view', match_id: 'm1', version, seat: 0, deadlines: { '0': 600 }, view })
    async function chess(paused: unknown = null) {
      renderApp(`/r/${TOKEN}`)
      await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
      const socket = FakeSocket.instances[0]!
      act(() => socket.open())
      act(() => socket.receive(roomState({ game: 'chess', config, paused, match: { id: 'm1', commit: 'ab', version: 1, finished: false, seats } })))
      act(() => socket.receive(matchView(views.opening!.views[0])))
      return socket
    }

    it('opens the chess table and names the AI by its level', async () => {
      await chess()
      expect(await screen.findByRole('region', { name: 'Mesa de xadrez' })).toBeInTheDocument()
      expect(await screen.findByText('Bot Clube')).toBeInTheDocument()
    })

    it('veils the chess table once when paused (the veil goes inside the table)', async () => {
      await chess({ by: ME.id, name: 'ana_1', resume_in: null })
      await screen.findByRole('region', { name: 'Mesa de xadrez' })
      expect(await screen.findAllByRole('dialog', { name: 'Pausado' })).toHaveLength(1)
    })

    it('after the end, the table stays until its player goes back to the room', async () => {
      const socket = await chess()
      await screen.findByRole('region', { name: 'Mesa de xadrez' })
      act(() => socket.receive(matchView(views.resign!.views.at(-1), 2)))
      act(() => socket.receive(roomState({ game: 'chess', config, match: { id: 'm1', commit: 'ab', version: 2, finished: true, seats } })))
      act(() => socket.receive({ type: 'match_over', match_id: 'm1', seed: '00', commit: 'ab', result: { winners: [0], scores: { '0': 1, '1': 0 }, seats: ['ana_1', 'Bot'], data: {} } }))
      await userEvent.click(await screen.findByRole('button', { name: 'Voltar à sala' }))
      expect(screen.queryByRole('region', { name: 'Mesa de xadrez' })).toBeNull()
      expect(screen.getByRole('heading', { name: 'Pódio' })).toBeInTheDocument()
    })

    it('says over the chess table that it is reconnecting', async () => {
      await chess()
      const tableRegion = await screen.findByRole('region', { name: 'Mesa de xadrez' })
      act(() => useRoomStore.setState({ status: 'reconnecting' }))
      expect(await within(tableRegion).findByText('Reconectando…')).toBeInTheDocument()
    })

    it('a move the server refused frees the chess table to play again', async () => {
      const start = vi.spyOn(ChessScene.prototype, 'start').mockResolvedValue()
      const apply = vi.spyOn(TableController.prototype, 'apply').mockImplementation(() => {})
      const release = vi.spyOn(TableController.prototype, 'release')
      try {
        const socket = await chess()
        await screen.findByRole('region', { name: 'Mesa de xadrez' })
        await waitFor(() => expect(start).toHaveBeenCalled())
        release.mockClear()
        act(() => socket.receive({ type: 'error', error: { STALE_ACTION: { message: 'stale' } } }))
        await waitFor(() => expect(release).toHaveBeenCalled())
      } finally { start.mockRestore(); apply.mockRestore(); release.mockRestore() }
    })
  })
})

