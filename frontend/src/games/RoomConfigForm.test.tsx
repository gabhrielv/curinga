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

  it('chess offers its four AI levels, from the easiest up', async () => {
    const { onSubmit } = renderForm(DEFAULT_CONFIGS.chess)
    const level = screen.getByLabelText('Nível da IA')
    expect(within(level).getAllByRole('option').map((o) => o.textContent)).toEqual(['Iniciante', 'Casual', 'Clube', 'Forte'])
    await userEvent.selectOptions(level, 'Casual')
    await userEvent.click(screen.getByRole('button', { name: 'Criar sala' }))
    expect(onSubmit).toHaveBeenCalledWith({ ...DEFAULT_CONFIGS.chess, ai_level: 'casual' })
  })

  it('the 21 keeps its four ways to deal the chaos', () => {
    const { modes } = renderForm(DEFAULT_CONFIGS.blackjack)
    expect(modes()).toEqual(['Desligadas', 'Escolhidas a dedo', 'Aleatórias', 'Draft'])
  })

  it("the 21's chosen chaos lists its ten cards, the first wave's six among them", async () => {
    const ids = ['moving_target', 'cursed_card', 'drunk_dealer', 'bust_insurance', 'gala_round', 'five_card_rule', 'white_flag', 'free_split', 'face_up', 'joker']
    mockApi({ 'GET /api/events': ids.map((id) => ({ id: `blackjack.${id}`, game: 'blackjack', rarity: 'common' })) })
    const onSubmit = vi.fn()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <RoomConfigForm initial={DEFAULT_CONFIGS.blackjack} submitLabel="Criar sala" onSubmit={onSubmit} />
      </QueryClientProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Escolhidas a dedo' }))
    const boxes = await within(screen.getByRole('group', { name: 'Cartas de caos' })).findAllByRole('checkbox')
    expect(boxes.map((b) => b.closest('label')!.textContent)).toEqual(['Limite móvel', 'Carta amaldiçoada', 'Dealer bêbado', 'Seguro de estouro', 'Rodada de gala', 'Regra dos cinco', 'Bandeira branca', 'Divisão livre', 'Carta virada', 'Curinga'])
    for (const name of ['Rodada de gala', 'Curinga']) await userEvent.click(screen.getByRole('checkbox', { name }))
    await userEvent.click(screen.getByRole('button', { name: 'Criar sala' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ events_mode: 'chosen', chosen_events: ['blackjack.gala_round', 'blackjack.joker'] }))
  })
})
