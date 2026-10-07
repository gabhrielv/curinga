import { act, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../design/motion'
import { pokerSeat, pokerView } from '../games/poker/fixtures'
import { PokerTable } from '../games/poker/PokerTable'
import type { LastHand, PokerView } from '../net/protocol'
import { PokerRewardLayer } from './PokerRewardLayer'
import { useRewardStore } from './store'

const NAMES = ['Ana', 'A Rocha', 'Bia']
const won = (over: Partial<LastHand> = {}): LastHand => ({
  hand: 12, board: ['KS', '7D', 'QH', '2C', '9S'], wild_index: null, inverted: false,
  shown: [
    { seat: 0, cards: ['KH', 'KD'], rank: 'three_of_a_kind', best: ['KS', 'KH', 'KD', 'QH', '9S'] },
    { seat: 1, cards: ['AS', 'JD'], rank: 'high_card', best: ['AS', 'KS', 'QH', 'JD', '9S'] },
  ],
  pots: [{ amount: 1200, winners: [0], eligible: [0, 1] }], deltas: [600, -600, 0], eliminated: [],
  ...over,
})
const before = pokerView({ hand: 12, board: ['KS', '7D', 'QH'] })
// The next hand is already dealt: new blinds in front of seats 0 and 1, new cards in my hand.
const after = (last: LastHand, chips = 1580): PokerView => pokerView({
  hand: 13, board: [], last_hand: last, to_act: 1,
  seats: [pokerSeat(0, { chips, bet: 20 }), pokerSeat(1, { bet: 40 }), pokerSeat(2)],
  you: { ...pokerView().you!, hole: ['2C', '3D'], hand_rank: 'high_card' },
})

function Table({ view }: { view: PokerView }) {
  return <PokerTable view={view} names={NAMES} onAction={() => {}} rewards={<PokerRewardLayer view={view} seat={0} names={NAMES} />} />
}
const board = () => within(screen.getByRole('group', { name: 'Mesa' }))
const mine = () => within(screen.getByRole('region', { name: 'Seu lugar' }))
// What screen readers hear: the layer's status line (the raise amount is an <output>, a status too).
const announced = () => screen.getAllByRole('status').map((s) => s.textContent).join(' | ')

describe('PokerRewardLayer, staged on the seats', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    setUserReducedMotion(null)
    useRewardStore.getState().reset()
  })

  it('runs the board out on the table, turns the cards on the seats and pops my hand', () => {
    const { rerender } = render(<Table view={before} />)
    rerender(<Table view={after(won())} />)
    expect(useRewardStore.getState().held).toBe(1000) // my stack before the hand, never the result early
    expect(board().getAllByRole('img')).toHaveLength(3) // the finished hand's flop, not the new empty board
    const rock = () => screen.getByRole('region', { name: 'A Rocha' })
    expect(within(rock()).queryByText('40')).toBeNull() // no bets from the next hand during the staging
    act(() => vi.advanceTimersByTime(700))
    expect(board().getByRole('img', { name: '9 de espadas' })).toBeInTheDocument() // the river ran out
    act(() => vi.advanceTimersByTime(400))
    expect(within(rock()).getByRole('img', { name: 'ás de espadas' })).toBeInTheDocument()
    expect(rock()).toHaveTextContent('Carta alta')
    expect(mine().getByRole('img', { name: 'rei de ouros' })).toBeInTheDocument() // my shown cards, not the new ones
    expect(mine().getByTestId('hand-name')).toHaveTextContent('Trinca')
    act(() => vi.advanceTimersByTime(700))
    expect(announced()).toContain('Ana leva 1.200 com Trinca')
    act(() => vi.advanceTimersByTime(3500))
    expect(screen.getByText('+600')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(12_000))
    expect(board().queryByRole('img', { name: '9 de espadas' })).toBeNull() // back to the new hand
    expect(mine().getByRole('img', { name: '2 de paus' })).toBeInTheDocument()
    expect(useRewardStore.getState().held).toBeNull()
    expect(useRewardStore.getState().played).toEqual(['hand'])
  })

  it('stages a pot won without a showdown, turning no cards', () => {
    const quiet = won({ shown: [], pots: [{ amount: 60, winners: [0], eligible: [0] }], deltas: [40, -20, -20] })
    const { rerender } = render(<Table view={before} />)
    rerender(<Table view={after(quiet, 1020)} />)
    act(() => vi.advanceTimersByTime(1600))
    expect(announced()).toContain('Ana leva 60')
    expect(within(screen.getByRole('region', { name: 'A Rocha' })).queryByRole('img', { name: 'ás de espadas' })).toBeNull()
    act(() => vi.advanceTimersByTime(1000))
    expect(screen.getByText('+40')).toBeInTheDocument()
  })

  it('puts the ribbon of a knockout on top of the hand', () => {
    const { rerender } = render(<Table view={before} />)
    rerender(<Table view={after(won({ eliminated: [1] }))} />)
    act(() => vi.advanceTimersByTime(6500))
    expect(screen.getByText('Eliminou A Rocha')).toBeInTheDocument()
  })

  it('answers chips, folds and all-ins at once, and skips a staging on tap', () => {
    const { rerender } = render(<Table view={before} />)
    rerender(<Table view={pokerView({ hand: 12, seats: [pokerSeat(0, { bet: 160 }), before.seats[1]!, before.seats[2]!] })} />)
    expect(useRewardStore.getState().played).toEqual(['chips'])
    rerender(<Table view={after(won())} />)
    act(() => vi.advanceTimersByTime(100))
    act(() => screen.getByRole('button', { name: 'Pular' }).click())
    act(() => vi.advanceTimersByTime(50))
    expect(screen.queryByRole('button', { name: 'Pular' })).toBeNull()
    expect(board().queryByRole('img', { name: 'rei de espadas' })).toBeNull()
    expect(useRewardStore.getState().held).toBeNull()
  })

  it('shows everything at once under reduced motion', () => {
    setUserReducedMotion(true)
    const { rerender } = render(<Table view={before} />)
    rerender(<Table view={after(won())} />)
    expect(board().getByRole('img', { name: '9 de espadas' })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'A Rocha' })).getByRole('img', { name: 'ás de espadas' })).toBeInTheDocument()
    expect(announced()).toContain('Ana leva 1.200 com Trinca')
    expect(useRewardStore.getState().held).toBeNull()
  })
})
