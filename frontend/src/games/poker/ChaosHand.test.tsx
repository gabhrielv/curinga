import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { PokerActionKind, PokerView } from '../../net/protocol'
import { ChaosHand } from './ChaosHand'
import { pokerSeat, pokerView } from './fixtures'

type You = NonNullable<PokerView['you']>

const NAMES = ['ana', 'A Rocha', 'bia']
const name = (seat: number) => NAMES[seat]!

/** My turn on the flop of a three-way hand, holding `chaos` with what each card asks for (the server's `you.needs`). */
function holding(chaos: string[], needs: You['needs'], you: Partial<You> = {}): PokerView {
  const base = pokerView()
  return pokerView({
    seats: [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet: 80 }), pokerSeat(2, { bet: 80 })],
    you: { ...base.you!, legal: ['fold', 'call', 'raise', 'all_in', 'play_card'], chaos_hand: chaos, needs, playable_cards: chaos.map((_, i) => i), ...you },
  })
}

function renderHand(view: PokerView) {
  const onAction = vi.fn()
  const result = render(<ChaosHand view={view} name={name} onAction={onAction} />)
  return { onAction, ...result }
}

describe('ChaosHand (poker)', () => {
  it('a spy with two opponents asks whom to spy and sends the target', async () => {
    const { onAction } = renderHand(holding(['poker.spy_card'], [{ target: [1, 2] }]))
    const play = screen.getByRole('button', { name: 'Jogar' })
    expect(play).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(play)
    expect(onAction).not.toHaveBeenCalled()
    expect(play).toHaveAttribute('aria-expanded', 'true')
    const choice = within(screen.getByRole('group', { name: 'Quem você quer espiar?' }))
    expect(choice.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent))
      .toEqual(['Espiar A Rocha', 'Espiar bia', 'Voltar'])
    await userEvent.click(choice.getByRole('button', { name: 'Espiar bia' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'play_card', index: 0, target: 2 })
  })

  it('a wild on the flop asks which board card and sends it', async () => {
    const { onAction } = renderHand(holding(['poker.wild_card'], [{ card: ['KS', '7D', 'QH'] }]))
    await userEvent.click(screen.getByRole('button', { name: 'Jogar' }))
    const choice = within(screen.getByRole('group', { name: 'Qual carta da mesa vira o seu curinga?' }))
    expect(choice.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      'rei de espadas vira o seu curinga', '7 de ouros vira o seu curinga', 'dama de copas vira o seu curinga', 'Voltar',
    ])
    await userEvent.click(choice.getByRole('button', { name: '7 de ouros vira o seu curinga' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'play_card', index: 0, card: '7D' })
  })

  it('a card with no needs plays at once', async () => {
    const { onAction } = renderHand(holding(['poker.three_cards'], [{}]))
    expect(screen.getByText('Três cartas')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Jogar' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'play_card', index: 0 })
    expect(screen.queryByRole('group')).toBeNull()
  })

  it('a Coringa played before the flop plays at once, with no card: its card is chosen when the flop comes', async () => {
    // Before the flop the server asks for nothing (`needs` is {}); the choice comes later, as `choose_wild`.
    const view = holding(['poker.wild_card'], [{}])
    const { onAction } = renderHand({ ...view, street: 'preflop', board: [] })
    await userEvent.click(screen.getByRole('button', { name: 'Jogar' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'play_card', index: 0 })
    expect(screen.queryByRole('group')).toBeNull()
  })

  it('there is no discard in poker', () => {
    // Even a view that still named the old Draft action: poker has no discard any more.
    const legal = ['fold', 'call', 'play_card', 'discard_card'] as unknown as PokerActionKind[]
    renderHand(holding(['poker.spy_card', 'poker.three_cards'], [{}, {}], { legal }))
    expect(screen.getByRole('heading', { name: 'Suas cartas de caos' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Descartar' })).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Jogar' })).toHaveLength(2)
  })

  it('Voltar closes the choice, plays nothing and gives the focus back to Jogar', async () => {
    const { onAction } = renderHand(holding(['poker.spy_card'], [{ target: [1, 2] }]))
    const play = screen.getByRole('button', { name: 'Jogar' })
    await userEvent.click(play)
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(screen.queryByRole('group')).toBeNull()
    expect(play).toHaveAttribute('aria-expanded', 'false')
    expect(play).toHaveFocus()
    expect(onAction).not.toHaveBeenCalled()
  })

  it('the whole choice is played from the keyboard', async () => {
    const { onAction } = renderHand(holding(['poker.wild_card'], [{ card: ['KS', '7D', 'QH'] }]))
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Jogar' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await userEvent.tab()
    await userEvent.tab()
    expect(screen.getByRole('button', { name: '7 de ouros vira o seu curinga' })).toHaveFocus()
    await userEvent.keyboard(' ')
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'play_card', index: 0, card: '7D' })
  })

  it('an open choice closes once the turn moves on', async () => {
    const view = holding(['poker.spy_card'], [{ target: [1, 2] }])
    const { rerender, onAction } = renderHand(view)
    await userEvent.click(screen.getByRole('button', { name: 'Jogar' }))
    expect(screen.getByRole('group')).toBeInTheDocument()
    // Someone bets and the turn comes back to me in the same hand: the old choice does not reopen.
    const history = [{ seat: 1, kind: 'raise', amount: 160, street: 'flop' as const, timed_out: false }]
    rerender(<ChaosHand view={{ ...view, history }} name={name} onAction={onAction} />)
    expect(screen.queryByRole('group')).toBeNull()
    expect(screen.getByRole('button', { name: 'Jogar' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('while a choice is open, the other cards and the heading step aside, and the hand says so for the table', async () => {
    const { container } = renderHand(holding(['poker.three_cards', 'poker.spy_card'], [{}, { target: [1, 2] }]))
    const root = container.firstElementChild!
    expect(root).not.toHaveAttribute('data-choosing')
    await userEvent.click(screen.getAllByRole('button', { name: 'Jogar' })[1]!)
    expect(screen.queryByText('Três cartas')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Suas cartas de caos' })).toBeNull()
    expect(screen.getByText('Carta espiã')).toBeInTheDocument()
    expect(root).toHaveAttribute('data-choosing')
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(screen.getByText('Três cartas')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Suas cartas de caos' })).toBeInTheDocument()
    expect(root).not.toHaveAttribute('data-choosing')
  })

  it('a card the server does not allow now shows no Jogar', () => {
    renderHand(holding(['poker.wild_card'], [{}], { playable_cards: [] }))
    expect(screen.getByText('Coringa')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Jogar' })).toBeNull()
  })

  it('names the choices in English too', async () => {
    const { i18n } = await import('../../i18n')
    await i18n.changeLanguage('en')
    try {
      renderHand(holding(['poker.spy_card', 'poker.wild_card'], [{ target: [1, 2] }, { card: ['KS', '7D', 'QH'] }]))
      await userEvent.click(screen.getAllByRole('button', { name: 'Play' })[0]!)
      expect(within(screen.getByRole('group', { name: 'Who do you want to spy on?' })).getByRole('button', { name: 'Spy on A Rocha' })).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Back' }))
      await userEvent.click(screen.getAllByRole('button', { name: 'Play' })[1]!)
      expect(within(screen.getByRole('group', { name: 'Which board card becomes your wild?' }))
        .getByRole('button', { name: '7 of diamonds becomes your wild' })).toBeInTheDocument()
    } finally {
      await i18n.changeLanguage('pt-BR')
    }
  })
})
