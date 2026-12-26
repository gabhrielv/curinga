import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bodiesOf, envelope, me, mockApi } from '../test/api'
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

  it('creates a poker room with its own chips, hand limit and blind speed, the chaos only on or off', async () => {
    const fetch = mockApi({ 'GET /api/me': me(), 'GET /api/events': CATALOG, 'POST /api/rooms': CREATED })
    const router = renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Criar sala' }))
    await userEvent.click(screen.getByRole('button', { name: 'Poker' }))
    expect(screen.queryByLabelText('Rodadas')).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Fichas iniciais'), '2000')
    await userEvent.selectOptions(screen.getByLabelText('Limite de mãos'), 'Sem limite')
    await userEvent.selectOptions(screen.getByLabelText('Velocidade das blinds'), 'Turbo')
    expect(screen.queryByRole('button', { name: 'Escolhidas a dedo' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Draft' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Desligadas' }))
    await userEvent.click(screen.getAllByRole('button', { name: 'Criar sala' }).at(-1)!)
    await waitFor(() => expect(router.state.location.pathname).toBe('/r/tok_abcdefghijklmnop'))
    expect(await bodiesOf(fetch, 'POST /api/rooms')).toEqual([{
      config: {
        game: 'poker', seats: 4, starting_chips: 2000, hand_limit: 0, blind_speed: 'turbo',
        events_mode: 'off', chosen_events: [], fill_with_bots: true,
      },
    }])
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

  describe('the solo run', () => {
    const run = { id: 'r1', creditor: 'agiota', ascension: 0, infinite: 0, act: 2, floor: 5, debt: 12_000, limit: 50_000, commit: 'ab' }
    const going = (changes: Partial<typeof run> = {}, more: Record<string, unknown> = {}) =>
      mockApi({ 'GET /api/me': me(), 'GET /api/runs/current': { ...run, ...changes }, ...more })
    const panel = () => screen.findByRole('region', { name: 'Run solo' })

    it('says what it is and opens a new one', async () => {
      mockApi({ 'GET /api/me': me(), 'GET /api/runs/current': null })
      renderApp('/')
      const card = await panel()
      expect(card).toHaveTextContent('Você joga devendo. Vença três bosses')
      expect(await within(card).findByRole('link', { name: 'Nova run' })).toHaveAttribute('href', '/run')
      expect(within(card).queryByRole('button')).toBeNull()
    })

    it('goes first while one is going on, with what I owe and where I am', async () => {
      going()
      renderApp('/')
      const on = await screen.findByRole('link', { name: 'Continuar a run' })
      expect(on).toHaveAttribute('href', '/run')
      expect(await panel()).toHaveTextContent('Você deve 12.000 ao Agiota, de 50.000.')
      expect(await panel()).toHaveTextContent('Ato 2, andar 5.')
      expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label') ?? region.querySelector('h2')!.textContent)).toEqual(['Run solo', 'Criar sala'])
    })

    it.each([
      [{ debt: 0, floor: 0, act: 1 }, 'Você deve nada ao Agiota', 'Ato 1, andar 1.'],
      [{ floor: 8 }, '12.000', 'Ato 2, na porta do boss.'],
      [{ ascension: 3 }, '12.000', 'Ato 2, andar 5. Ascensão 3.'],
      [{ ascension: 10, infinite: 2 }, '12.000', 'Infinito 2.'],
    ])('tells %o', async (changes, debt, where) => {
      going(changes)
      renderApp('/')
      await screen.findByRole('link', { name: 'Continuar a run' })
      expect(await panel()).toHaveTextContent(debt)
      expect(await panel()).toHaveTextContent(where)
    })

    it('gives one up for another only after asking', async () => {
      const fetch = going({}, { 'POST /api/runs/current/abandon': new Response(null, { status: 204 }) })
      const router = renderApp('/')
      await userEvent.click(await screen.findByRole('button', { name: 'Abandonar e começar outra' }))
      const asked = screen.getByRole('group', { name: 'Abandonar esta run?' })
      await userEvent.click(within(asked).getByRole('button', { name: 'Voltar' }))
      expect(screen.queryByRole('group')).toBeNull()
      expect(fetch.mock.calls.some(([request]) => request.method === 'POST')).toBe(false)
      await userEvent.click(screen.getByRole('button', { name: 'Abandonar e começar outra' }))
      await userEvent.click(screen.getByRole('button', { name: 'Abandonar' }))
      await waitFor(() => expect(router.state.location.pathname).toBe('/run'))
    })

    it('says why it could not give it up', async () => {
      going({}, { 'POST /api/runs/current/abandon': envelope('RATE_LIMITED', 429) })
      const router = renderApp('/')
      await userEvent.click(await screen.findByRole('button', { name: 'Abandonar e começar outra' }))
      await userEvent.click(screen.getByRole('button', { name: 'Abandonar' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Muitas tentativas')
      expect(router.state.location.pathname).toBe('/')
    })
  })
})
