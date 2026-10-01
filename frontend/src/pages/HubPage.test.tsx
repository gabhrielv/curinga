import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bodiesOf, me, mockApi } from '../test/api'
import { renderApp } from '../test/renderApp'

const CATALOG = [
  { id: 'blackjack.moving_target', game: 'blackjack', rarity: 'common' },
  { id: 'blackjack.drunk_dealer', game: 'blackjack', rarity: 'common' },
]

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
})
