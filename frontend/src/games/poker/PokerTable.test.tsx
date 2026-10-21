import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { presets } from './raise'
import { pokerSeat, pokerView } from './fixtures'
import { PokerTable } from './PokerTable'

const NAMES = ['ana', 'A Rocha', 'bia']

describe('PokerTable', () => {
  it('shows my cards with the name of my hand and the others on the rim', () => {
    render(<PokerTable view={pokerView()} names={NAMES} onAction={() => {}} />)
    expect(screen.getByRole('img', { name: 'ás de espadas' })).toBeInTheDocument()
    expect(screen.getByTestId('hand-name')).toHaveTextContent('Par')
    const rock = screen.getByRole('region', { name: 'A Rocha' })
    expect(rock).toHaveTextContent('980')
    expect(within(rock).getAllByRole('img', { name: 'carta virada para baixo' })).toHaveLength(2)
    expect(screen.getByRole('region', { name: 'bia' })).toHaveTextContent('Desistiu')
    expect(screen.getByLabelText('Botão')).toHaveTextContent('D')
    expect(screen.getByText('Pote 240')).toBeInTheDocument()
  })

  it('marks the wild board card only once it is dealt and names an inverted hand', () => {
    const { rerender } = render(<PokerTable view={pokerView()} names={NAMES} />)
    expect(screen.queryByRole('img', { name: /curinga/ })).toBeNull()
    rerender(<PokerTable view={pokerView({ wild_index: 1, inverted: false })} names={NAMES} />)
    expect(screen.getByRole('img', { name: '7 de ouros, curinga' })).toBeInTheDocument()
    rerender(<PokerTable view={pokerView({ inverted: true })} names={NAMES} />)
    expect(screen.getByTestId('hand-name')).toHaveTextContent('Par (invertida)')
  })

  it('opens a player’s public stats on tap', async () => {
    render(<PokerTable view={pokerView()} names={NAMES} />)
    const plate = within(screen.getByRole('region', { name: 'A Rocha' })).getByRole('button')
    expect(plate).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(plate)
    expect(plate).toHaveAttribute('aria-expanded', 'true')
    const stats = within(screen.getByRole('region', { name: 'A Rocha' }))
    expect(stats.getByText('Mãos jogadas').nextSibling).toHaveTextContent('30%')
  })

  it('shows the spy the spied card and everyone else who spied whom', () => {
    const spy = { spy: 0, target: 1 }
    render(<PokerTable view={pokerView({ spy, you: { ...pokerView().you!, spied: { seat: 1, card: 'QC' } } })} names={NAMES} />)
    const rock = screen.getByRole('region', { name: 'A Rocha' })
    expect(within(rock).getByRole('img', { name: 'dama de paus' })).toBeInTheDocument()
    expect(rock).toHaveTextContent('você espiou')
  })

  it('tells a spectator who spied whom without any card', () => {
    render(<PokerTable view={pokerView({ spy: { spy: 2, target: 1 }, you: null })} names={NAMES} />)
    const rock = screen.getByRole('region', { name: 'A Rocha' })
    expect(rock).toHaveTextContent('bia espiou A Rocha')
    expect(within(rock).queryByRole('img', { name: 'dama de paus' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Desistir' })).toBeNull()
  })

  it('calls, folds and raises from the bar, never below the minimum raise', async () => {
    const onAction = vi.fn()
    render(<PokerTable view={pokerView()} names={NAMES} onAction={onAction} />)
    await userEvent.click(screen.getByRole('button', { name: 'Pagar 80' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'call' })
    const slider = screen.getByRole('slider', { name: 'Valor do aumento' })
    expect(slider).toHaveAttribute('min', '160')
    await userEvent.click(screen.getByRole('button', { name: 'Aumentar para 160' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'raise', amount: 160 })
    await userEvent.click(screen.getByRole('button', { name: 'Pote' }))
    await userEvent.click(screen.getByRole('button', { name: 'Aumentar para 400' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'raise', amount: 400 })
    await userEvent.click(screen.getByRole('button', { name: 'All-in' }))
    await userEvent.click(screen.getByRole('button', { name: /^All-in 1\.020$/ }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'all_in' })
    await userEvent.click(screen.getByRole('button', { name: 'Desistir' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'fold' })
  })

  it('checks when nothing is owed and plays a chaos card on my turn, never off it', async () => {
    const onAction = vi.fn()
    const you = {
      ...pokerView().you!, legal: ['fold' as const, 'check' as const, 'play_card' as const], to_call: 0,
      chaos_hand: ['poker.three_cards'], needs: [{}], playable_cards: [0],
    }
    const { rerender } = render(<PokerTable view={pokerView({ current_bet: 0, you })} names={NAMES} onAction={onAction} />)
    await userEvent.click(screen.getByRole('button', { name: 'Jogar' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'play_card', index: 0 })
    await userEvent.click(screen.getByRole('button', { name: 'Passar' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'check' })
    rerender(<PokerTable view={pokerView({ to_act: 1, you: { ...you, legal: [], playable_cards: [] } })} names={NAMES} onAction={onAction} />)
    expect(screen.queryByRole('button', { name: 'Desistir' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Jogar' })).toBeNull()
  })

  it('asks whom to spy on in my seat bar and names the opponents as the table does', async () => {
    const onAction = vi.fn()
    const seats = [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet: 80 }), pokerSeat(2, { bet: 80 })]
    const you = {
      ...pokerView().you!, legal: ['fold' as const, 'call' as const, 'play_card' as const],
      chaos_hand: ['poker.spy_card'], needs: [{ target: [1, 2] }], playable_cards: [0],
    }
    render(<PokerTable view={pokerView({ seats, you })} names={NAMES} onAction={onAction} />)
    const mine = within(screen.getByRole('region', { name: 'Seu lugar' }))
    await userEvent.click(mine.getByRole('button', { name: 'Jogar' }))
    await userEvent.click(mine.getByRole('button', { name: 'Espiar bia' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'play_card', index: 0, target: 2 })
  })

  it('shows a card played this hand in the cartouche with whose it is', () => {
    const active = [{ id: 'poker.three_cards', params: {}, owner: 1, remaining: 1, street: 'flop' as const, at: 2 }]
    render(<PokerTable view={pokerView({ events: { active, pending: [] } })} names={NAMES} />)
    const cartouche = screen.getByRole('region', { name: 'Eventos de caos' })
    expect(cartouche).toHaveTextContent('Três cartas')
    expect(cartouche).toHaveTextContent('jogada por A Rocha')
  })

  it('describes every played card from the table’s side, whoever played it', () => {
    const ids = ['poker.wild_card', 'poker.spy_card', 'poker.three_cards', 'poker.inverted_hand']
    const active = ids.map((id, at) => ({ id, params: {}, owner: 1, remaining: 1, street: 'flop' as const, at }))
    render(<PokerTable view={pokerView({ events: { active, pending: [] } })} names={NAMES} />)
    const cartouche = screen.getByRole('region', { name: 'Eventos de caos' })
    expect(within(cartouche).getByText('Coringa')).toBeInTheDocument()
    expect(cartouche).toHaveTextContent('Quem jogou escolhe uma carta da mesa que vale qualquer carta, só para si, nesta mão.')
    expect(cartouche).toHaveTextContent('Quem jogou vê uma das cartas de um adversário nesta mão.')
    expect(cartouche).toHaveTextContent('Quem jogou recebe uma terceira carta nesta mão.')
    expect(cartouche.textContent).not.toMatch(/você|secreta/i)
  })

  it('computes the presets from the pot after my call', () => {
    const view = pokerView()
    expect(presets(view, view.you!)).toEqual({ half: 240, pot: 400, max: 1020 })
    const short = pokerView({ seats: [pokerSeat(0, { chips: 100 })] })
    expect(presets(short, { ...short.you!, raise: { min: 100, max: 100 } })).toEqual({ half: 100, pot: 100, max: 100 })
  })

})

describe('PokerTable, the approved layout (DESIGN.md "Mesa de poker")', () => {
  it('puts each opponent’s bet and blind marker on their plate', () => {
    render(<PokerTable view={pokerView()} names={NAMES} onAction={() => {}} />)
    const rock = screen.getByRole('region', { name: 'A Rocha' })
    expect(within(rock).getByLabelText('Botão')).toHaveTextContent('D')
    expect(within(rock).getByText('80')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'bia' })).getByLabelText('Small blind')).toHaveTextContent('SB')
  })

  it('keeps my cards, my hand and my turn in my seat bar, next to the actions', () => {
    render(<PokerTable view={pokerView()} names={NAMES} onAction={() => {}} deadlines={{ '0': Date.now() + 20_000 }} />)
    const mine = screen.getByRole('region', { name: 'Seu lugar' })
    expect(within(mine).getByRole('img', { name: 'ás de espadas' })).toBeInTheDocument()
    expect(within(mine).getByTestId('hand-name')).toHaveTextContent('Par')
    expect(within(mine).getByText('Sua vez')).toBeInTheDocument()
    expect(within(mine).getByRole('button', { name: 'Pagar 80' })).toBeInTheDocument()
  })

  it('gives a spectator a plate for every seat, the bottom one included', () => {
    render(<PokerTable view={pokerView({ you: null })} names={NAMES} />)
    expect(screen.getByRole('region', { name: 'ana' })).toHaveTextContent('1.020')
    expect(screen.queryByRole('region', { name: 'Seu lugar' })).toBeNull()
  })

  it('shows All-in in my seat bar while I am all in', () => {
    const me = pokerSeat(0, { chips: 0, bet: 1020, all_in: true })
    const you = { ...pokerView().you!, legal: [] }
    render(<PokerTable view={pokerView({ seats: [me, pokerView().seats[1]!, pokerView().seats[2]!], you })} names={NAMES} onAction={() => {}} />)
    expect(within(screen.getByRole('region', { name: 'Seu lugar' })).getByText('All-in')).toBeInTheDocument()
  })

  it('shows neither All-in nor the last hand in my seat bar once the match is over', () => {
    const me = pokerSeat(0, { chips: 0, bet: 0, all_in: true, eliminated: true })
    render(<PokerTable view={pokerView({ phase: 'over', to_act: null, seats: [me, pokerView().seats[1]!, pokerView().seats[2]!], you: { ...pokerView().you!, legal: [] } })} names={NAMES} onAction={() => {}} />)
    const bar = within(screen.getByRole('region', { name: 'Seu lugar' }))
    expect(bar.queryByText('All-in')).toBeNull()
    expect(bar.queryByTestId('hand-name')).toBeNull()
  })

  it('opens the raise sizing with a tap on Aumentar and closes it with Voltar', async () => {
    render(<PokerTable view={pokerView()} names={NAMES} onAction={() => {}} />)
    const open = screen.getByRole('button', { name: 'Aumentar' })
    expect(open).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(open)
    expect(open).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(open).toHaveAttribute('aria-expanded', 'false')
  })
})
