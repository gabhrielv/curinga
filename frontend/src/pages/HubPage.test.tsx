import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bodiesOf, me, mockApi } from '../test/api'
import { renderApp } from '../test/renderApp'

const CATALOG = [
  { id: 'blackjack.moving_target', game: 'blackjack', rarity: 'common' },
  { id: 'blackjack.drunk_dealer', game: 'blackjack', rarity: 'common' },
  { id: 'poker.spy_card', game: 'poker', rarity: 'common' },
]
const CREATED = { room_id: '00000000-0000-4000-8000-000000000009', token: 'tok_abcdefghijklmnop', url: '/r/tok_abcdefghijklmnop' }

describe('HubPage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('creates a 21 room with the chosen setup and opens its link', async () => {
    const fetch = mockApi({
      'GET /api/me': me(),
      'GET /api/events': CATALOG,
      'POST /api/rooms': { room_id: '00000000-0000-4000-8000-000000000009', token: 'tok_abcdefghijklmnop', url: '/r/tok_abcdefghijklmnop' },
    })
    const router = renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Criar sala' }))
    await userEvent.selectOptions(screen.getByLabelText('Cadeiras'), '3')
    await userEvent.click(screen.getByRole('button', { name: 'Desligadas' }))
    await userEvent.click(screen.getAllByRole('button', { name: 'Criar sala' }).at(-1)!)
    await waitFor(() => expect(router.state.location.pathname).toBe('/r/tok_abcdefghijklmnop'))
    expect(await bodiesOf(fetch, 'POST /api/rooms')).toEqual([{
      config: { game: 'blackjack', seats: 3, total_rounds: 10, events_mode: 'off', chosen_events: [], fill_with_bots: true },
    }])
  })

  it('needs at least one card when the host picks the chaos cards by hand', async () => {
    mockApi({ 'GET /api/me': me(), 'GET /api/events': CATALOG })
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Criar sala' }))
    await userEvent.click(screen.getByRole('button', { name: 'Escolhidas a dedo' }))
    const submit = screen.getAllByRole('button', { name: 'Criar sala' }).at(-1)!
    expect(submit).toBeDisabled()
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Limite móvel' }))
    expect(submit).toBeEnabled()
  })

  it('creates a poker room with its own chips, hand limit and blind speed', async () => {
    const fetch = mockApi({ 'GET /api/me': me(), 'GET /api/events': CATALOG, 'POST /api/rooms': CREATED })
    const router = renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Criar sala' }))
    await userEvent.click(screen.getByRole('button', { name: 'Poker' }))
    expect(screen.queryByLabelText('Rodadas')).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Fichas iniciais'), '2000')
    await userEvent.selectOptions(screen.getByLabelText('Limite de mãos'), 'Sem limite')
    await userEvent.selectOptions(screen.getByLabelText('Velocidade das blinds'), 'Turbo')
    await userEvent.click(screen.getByRole('button', { name: 'Escolhidas a dedo' }))
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Carta espiã' }))
    expect(screen.queryByRole('checkbox', { name: 'Limite móvel' })).toBeNull() // only poker cards
    await userEvent.click(screen.getAllByRole('button', { name: 'Criar sala' }).at(-1)!)
    await waitFor(() => expect(router.state.location.pathname).toBe('/r/tok_abcdefghijklmnop'))
    expect(await bodiesOf(fetch, 'POST /api/rooms')).toEqual([{
      config: {
        game: 'poker', seats: 4, starting_chips: 2000, hand_limit: 0, blind_speed: 'turbo',
        events_mode: 'chosen', chosen_events: ['poker.spy_card'], fill_with_bots: true,
      },
    }])
    const catalogCalls = fetch.mock.calls.map(([r]) => new URL(r.url)).filter((u) => u.pathname === '/api/events')
    expect(catalogCalls.map((u) => u.searchParams.get('game'))).toContain('poker')
  })

  it('creates a chess room: its clock and the AI level, the chaos only on or off', async () => {
    const fetch = mockApi({ 'GET /api/me': me(), 'GET /api/events': CATALOG, 'POST /api/rooms': CREATED })
    const router = renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Criar sala' }))
    await userEvent.click(screen.getByRole('button', { name: 'Xadrez' }))
    expect(screen.queryByLabelText('Cadeiras')).toBeNull() // always two
    expect(screen.queryByRole('button', { name: 'Escolhidas a dedo' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Draft' })).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Relógio'), 'Sem relógio')
    await userEvent.selectOptions(screen.getByLabelText('Nível da IA'), 'Forte')
    await userEvent.click(screen.getByRole('button', { name: 'Desligadas' }))
    await userEvent.click(screen.getAllByRole('button', { name: 'Criar sala' }).at(-1)!)
    await waitFor(() => expect(router.state.location.pathname).toBe('/r/tok_abcdefghijklmnop'))
    expect(await bodiesOf(fetch, 'POST /api/rooms')).toEqual([{
      config: { game: 'chess', seats: 2, clock: 'none', ai_level: 'strong', events_mode: 'off', chosen_events: [], fill_with_bots: true },
    }])
  })
})
