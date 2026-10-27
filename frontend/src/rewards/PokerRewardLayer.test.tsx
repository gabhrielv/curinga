import { act, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../design/motion'
import { DESKTOP } from '../design/useMedia'
import { pokerSeat, pokerView } from '../games/poker/fixtures'
import { PokerTable } from '../games/poker/PokerTable'
import type { LastHand, PokerView } from '../net/protocol'
import { PokerRewardLayer } from './PokerRewardLayer'
import { useRewardStore } from './store'

const NAMES = ['Ana', 'A Rocha', 'Bia']
const won = (over: Partial<LastHand> = {}): LastHand => ({
  hand: 12, board: ['KS', '7D', 'QH', '2C', '9S'], inverted: false,
  shown: [
    { seat: 0, cards: ['KH', 'KD'], rank: 'three_of_a_kind', best: ['KS', 'KH', 'KD', 'QH', '9S'], wild: null, wild_as: null },
    { seat: 1, cards: ['AS', 'JD'], rank: 'high_card', best: ['AS', 'KS', 'QH', 'JD', '9S'], wild: null, wild_as: null },
  ],
  pots: [{ amount: 1200, winners: [0], eligible: [0, 1], shares: [1200] }], deltas: [600, -600, 0], eliminated: [],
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

  it('keeps staging a finished hand when the window crosses the desktop breakpoint', () => {
    const { rerender } = render(<Table view={before} />) // the phone's table
    rerender(<Table view={after(won())} />)
    act(() => vi.advanceTimersByTime(1500))
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === DESKTOP, addEventListener: () => {}, removeEventListener: () => {} })))
    rerender(<Table view={after(won())} />) // a tablet turned: the desktop's table, with a new reward layer
    expect(document.querySelector('[data-layout="wide"]')).not.toBeNull()
    expect(useRewardStore.getState().reveal).not.toBeNull()
    act(() => vi.advanceTimersByTime(9000))
    expect(announced()).toContain('Ana leva 1.200 com Trinca')
    vi.unstubAllGlobals()
  })

  it('tells screen readers what the seats do in the next hand while the finished one is staged', () => {
    const { rerender } = render(<Table view={before} />)
    rerender(<Table view={after(won())} />)
    act(() => vi.advanceTimersByTime(400))
    rerender(<Table view={{ ...after(won()), history: [{ seat: 1, kind: 'call', amount: 40, street: 'preflop', timed_out: false }] }} />)
    expect(screen.getByText(/^A Rocha pagou/)).toBeInTheDocument()
  })

  it('turns the all-in hands up, then runs the board out card by card and pops my hand', () => {
    const { rerender } = render(<Table view={before} />)
    rerender(<Table view={after(won())} />)
    expect(useRewardStore.getState().held).toBe(1000) // my stack before the hand, never the result early
    expect(board().getAllByRole('img')).toHaveLength(3) // the finished hand's flop, not the new empty board
    const rock = () => screen.getByRole('region', { name: 'A Rocha' })
    expect(within(rock()).queryByText('40')).toBeNull() // no bets from the next hand during the staging
    act(() => vi.advanceTimersByTime(400))
    // Everyone is all in: the hands turn up first, before a single card is dealt.
    expect(within(rock()).getByRole('img', { name: 'ás de espadas' })).toBeInTheDocument()
    // My finished hand turns on my own plate at the foot of the table; my seat bar stays on the live hand.
    expect(within(screen.getByRole('region', { name: 'Ana' })).getByRole('img', { name: 'rei de ouros' })).toBeInTheDocument()
    expect(mine().getByRole('img', { name: '2 de paus' })).toBeInTheDocument()
    expect(mine().getByTestId('hand-name')).toHaveTextContent('Carta alta')
    expect(board().getAllByRole('img', { name: /de / })).toHaveLength(3)
    // No hand names yet: they would tell who wins before the turn and the river.
    expect(rock()).not.toHaveTextContent('Carta alta')
    expect(screen.getByRole('region', { name: 'Ana' })).not.toHaveTextContent('Trinca')
    act(() => vi.advanceTimersByTime(700))
    expect(board().getByRole('img', { name: 'carta virada para baixo' })).toBeInTheDocument() // the turn arrives face down
    act(() => vi.advanceTimersByTime(800))
    expect(board().getByRole('img', { name: '2 de paus' })).toBeInTheDocument() // and turns
    act(() => vi.advanceTimersByTime(2200))
    expect(board().getByRole('img', { name: '9 de espadas' })).toBeInTheDocument() // the river, after a longer wait
    expect(rock()).toHaveTextContent('Carta alta')
    expect(screen.getByRole('region', { name: 'Ana' })).toHaveTextContent('Trinca')
    act(() => vi.advanceTimersByTime(800))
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
    const quiet = won({ shown: [], pots: [{ amount: 60, winners: [0], eligible: [0], shares: [60] }], deltas: [40, -20, -20] })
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
    act(() => vi.advanceTimersByTime(9000)) // an all-in run-out, then the rung
    expect(screen.getByText('Eliminou A Rocha')).toBeInTheDocument()
  })

  it('stamps my all-in over the table and the others’ on their plates, at once', () => {
    const { rerender } = render(<Table view={before} />)
    rerender(<Table view={pokerView({ hand: 12, board: ['KS', '7D', 'QH'], seats: [pokerSeat(0, { chips: 0, bet: 1020, all_in: true }), before.seats[1]!, before.seats[2]!],
      you: { ...before.you!, legal: [] } })} />)
    expect(document.querySelector('[data-reward="allin-stamp"]')).toHaveTextContent('All-in')
    expect(useRewardStore.getState().played).toEqual(['all_in'])
    act(() => vi.advanceTimersByTime(2000))
    expect(document.querySelector('[data-reward="allin-stamp"]')).toBeNull()
    rerender(<Table view={pokerView({ hand: 12, board: ['KS', '7D', 'QH'], seats: [pokerSeat(0, { chips: 0, bet: 1020, all_in: true }), pokerSeat(1, { chips: 0, bet: 980, all_in: true }), before.seats[2]!],
      you: { ...before.you!, legal: [] } })} />)
    expect(document.querySelector('.reward-fx-layer [data-reward="allin-stamp"]')).toHaveTextContent('All-in') // clipped to the screen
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

  it('flies a pot another seat won to its plate, with its amount', () => {
    const lost = won({ pots: [{ amount: 1200, winners: [1], eligible: [0, 1], shares: [1200] }], deltas: [-600, 600, 0] })
    const { rerender } = render(<Table view={before} />)
    rerender(<Table view={after(lost, 380)} />)
    act(() => vi.advanceTimersByTime(6000)) // the run-out, the results, then the chips land on A Rocha
    const tags = [...document.querySelectorAll('.reward-fx-layer .tm-tag')].map((el) => el.textContent)
    expect(tags).toContain('Ganhou 1.200')
    expect(document.querySelector('.reward-fx-layer .tm-slam')).toHaveTextContent('+1.200')
  })

  it('brings the pot’s pile back once a staged pot has flown off, mine or another’s', () => {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === DESKTOP, addEventListener: () => {}, removeEventListener: () => {} })))
    // jsdom draws no animations: record each one, and whether it was undone.
    const played: { el: Element; cancelled: boolean }[] = []
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      value(this: Element) {
        const a = { el: this, cancelled: false, onfinish: null, cancel: () => { a.cancelled = true } }
        played.push(a)
        return a
      },
    })
    try {
      for (const last of [won(), won({ pots: [{ amount: 1200, winners: [1], eligible: [0, 1], shares: [1200] }], deltas: [-600, 600, 0] })]) {
        played.length = 0
        const { rerender, unmount } = render(<Table view={before} />)
        rerender(<Table view={after(last, last.deltas[0]! > 0 ? 1580 : 380)} />)
        act(() => vi.advanceTimersByTime(20_000)) // the staging plays to its end
        const fades = played.filter((a) => a.el.getAttribute('data-reward') === 'pile')
        expect(fades.length).toBeGreaterThan(0)
        expect(fades.every((a) => a.cancelled)).toBe(true)
        unmount()
        useRewardStore.getState().reset()
      }
    } finally {
      delete (Element.prototype as { animate?: unknown }).animate
      vi.unstubAllGlobals()
    }
  })

  it('stamps each winner of a split pot with exactly what it took, the odd chip included', () => {
    const split = won({ pots: [{ amount: 1201, winners: [1, 2], eligible: [0, 1, 2], shares: [601, 600] }], deltas: [-600, 201, 199] })
    const { rerender } = render(<Table view={before} />)
    rerender(<Table view={after(split, 380)} />)
    const slams = new Set<string>()
    for (let t = 0; t < 8000; t += 100) {
      act(() => vi.advanceTimersByTime(100))
      document.querySelectorAll('.reward-fx-layer .tm-slam').forEach((el) => slams.add(el.textContent ?? ''))
    }
    expect([...slams]).toEqual(expect.arrayContaining(['+601', '+600']))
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

describe('PokerRewardLayer bounds', () => {
  it('clips what it stages to the table, so a big pop or a long ribbon never scrolls the page sideways', () => {
    render(<Table view={before} />)
    const stage = document.querySelector('[data-reward="stage"]')!
    expect(stage.querySelector('[data-reward="name"]')!.parentElement).toHaveClass('overflow-hidden')
  })
})
