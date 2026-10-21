import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockApi } from '../test/api'
import { DEFAULT_CONFIGS, type RoomConfig } from './config'
import { RoomConfigForm } from './RoomConfigForm'

const CATALOG = [
  { id: 'blackjack.moving_target', game: 'blackjack', rarity: 'common' },
  { id: 'poker.spy_card', game: 'poker', rarity: 'common' },
]

function renderForm(initial: RoomConfig) {
  mockApi({ 'GET /api/events': CATALOG })
  const onSubmit = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <RoomConfigForm initial={initial} submitLabel="Criar sala" onSubmit={onSubmit} />
    </QueryClientProvider>,
  )
  const modes = () => within(screen.getByRole('group', { name: 'Cartas de caos' })).getAllByRole('button').map((b) => b.textContent)
  return { onSubmit, modes }
}

describe('RoomConfigForm', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('poker offers events off or on only', async () => {
    const { onSubmit, modes } = renderForm(DEFAULT_CONFIGS.poker)
    expect(modes()).toEqual(['Desligadas', 'Aleatórias'])
    expect(screen.getByRole('button', { name: 'Aleatórias' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Desligadas' }))
    await userEvent.click(screen.getByRole('button', { name: 'Criar sala' }))
    expect(onSubmit).toHaveBeenCalledWith({ ...DEFAULT_CONFIGS.poker, events_mode: 'off', chosen_events: [] })
  })

  it('the 21 keeps its four ways to deal the chaos', () => {
    const { modes } = renderForm(DEFAULT_CONFIGS.blackjack)
    expect(modes()).toEqual(['Desligadas', 'Escolhidas a dedo', 'Aleatórias', 'Draft'])
  })
})
