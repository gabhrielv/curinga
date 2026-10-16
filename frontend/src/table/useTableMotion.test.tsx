import { render, screen } from '@testing-library/react'
import { gsap } from 'gsap'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../design/motion'
import { DESKTOP } from '../design/useMedia'
import { pokerSeat, pokerView } from '../games/poker/fixtures'
import { PokerTable } from '../games/poker/PokerTable'
import type { PokerView } from '../net/protocol'

const NAMES = ['ana', 'A Rocha', 'bia']
type Line = PokerView['history'][number]
const line = (seat: number, kind: string, amount: number, timed_out = false): Line => ({ seat, kind, amount, street: 'flop', timed_out })
const layer = () => document.querySelector('.reward-fx-layer')!
// GSAP does not tick under jsdom: this plays every running tween to its end, as a browser would.
const finishTweens = () => gsap.globalTimeline.getChildren(false, true, true).forEach((t) => t.progress(1))
const desktop = () => vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === DESKTOP, addEventListener: () => {}, removeEventListener: () => {} })))
const drawn = () => document.querySelectorAll('.reward-fx-layer .tm')
const tags = () => [...document.querySelectorAll('.reward-fx-layer .tm-tag')].map((el) => el.textContent)

function Live({ view }: { view: PokerView }) {
  return <PokerTable view={view} names={NAMES} onAction={() => {}} rewards={<span />} />
}

describe('the table’s motion layer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    setUserReducedMotion(null)
    document.querySelector('.reward-fx-layer')?.remove()
  })

  it('says what each seat did, over its seat and to screen readers, once', () => {
    const before = pokerView({ history: [line(1, 'raise', 80)] })
    const { rerender } = render(<Live view={before} />)
    rerender(<Live view={pokerView({ to_act: 2, history: [line(1, 'raise', 80), line(0, 'call', 80), line(2, 'fold', 0, true)] })} />)
    act(() => vi.advanceTimersByTime(100))
    expect(tags()).toEqual(['Pagou 80', 'Tempo esgotado'])
    expect(screen.getByText('ana pagou 80. Tempo esgotado para bia')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(2000))
    expect(tags()).toEqual([])
  })

  it('keeps one pill per seat: a new action replaces the last', () => {
    const { rerender } = render(<Live view={pokerView({ history: [] })} />)
    rerender(<Live view={pokerView({ history: [line(1, 'check', 0)] })} />)
    act(() => vi.advanceTimersByTime(300))
    rerender(<Live view={pokerView({ history: [line(1, 'check', 0), line(1, 'raise', 80)] })} />)
    act(() => vi.advanceTimersByTime(10))
    expect(tags()).toEqual(['Apostou 80'])
  })

  it('tells the actions even under reduced motion, without moving them', () => {
    setUserReducedMotion(true)
    const { rerender } = render(<Live view={pokerView({ history: [] })} />)
    rerender(<Live view={pokerView({ history: [line(1, 'raise', 300)] })} />)
    act(() => vi.advanceTimersByTime(10))
    expect(tags()).toEqual(['Apostou 300'])
  })

  it('stays still without the reward layer (a bare table)', () => {
    const { rerender } = render(<PokerTable view={pokerView({ history: [] })} names={NAMES} />)
    rerender(<PokerTable view={pokerView({ history: [line(1, 'raise', 300)] })} names={NAMES} />)
    act(() => vi.advanceTimersByTime(10))
    expect(tags()).toEqual([])
  })

  it('flies a bet’s chips to its stack, which shows each one as it lands, then slams the amount', () => {
    desktop()
    const seats = (bet: number) => [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet }), pokerSeat(2)]
    const { rerender } = render(<Live view={pokerView({ seats: seats(0), history: [], current_bet: 0 })} />)
    rerender(<Live view={pokerView({ seats: seats(80), history: [line(1, 'raise', 80)] })} />)
    const chips = [...document.querySelectorAll<HTMLElement>('[data-bet-key="1"] [data-chip]')]
    expect(chips.length).toBeGreaterThan(0)
    expect(chips.every((c) => c.style.opacity === '0')).toBe(true) // waiting for their chip to land
    act(() => vi.advanceTimersByTime(30))
    expect(layer().querySelectorAll('.tm-coin').length).toBeGreaterThan(0)
    act(() => vi.advanceTimersByTime(800))
    expect(chips.every((c) => c.style.opacity === '')).toBe(true)
    expect(layer().querySelector('.tm-slam')).toHaveTextContent('80')
    act(() => vi.advanceTimersByTime(2000))
    expect(layer().querySelectorAll('.tm-coin, .tm-slam')).toHaveLength(0)
  })

  it('throws a folded hand to the middle and knocks for a check', () => {
    const seats = (folded: boolean) => [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet: 80 }), pokerSeat(2, folded ? { folded: true, in_hand: false, cards: 0 } : {})]
    const { rerender } = render(<Live view={pokerView({ seats: seats(false), history: [] })} />)
    rerender(<Live view={pokerView({ seats: seats(true), history: [line(2, 'fold', 0), line(0, 'check', 0)] })} />)
    act(() => vi.advanceTimersByTime(100))
    expect(layer().querySelectorAll('.tm-ghost [data-card-key^="12:seat-2-"]')).toHaveLength(2)
    expect(layer().querySelectorAll('.tm-ripple').length).toBeGreaterThan(0)
    act(() => vi.advanceTimersByTime(2500))
    expect(layer().querySelectorAll('.tm-ghost, .tm-ripple')).toHaveLength(0)
  })

  it('shows chips at once and throws nothing under reduced motion', () => {
    desktop()
    setUserReducedMotion(true)
    const seats = (bet: number, folded: boolean) => [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet }), pokerSeat(2, folded ? { folded: true, in_hand: false, cards: 0 } : {})]
    const { rerender } = render(<Live view={pokerView({ seats: seats(0, false), history: [] })} />)
    rerender(<Live view={pokerView({ seats: seats(80, true), history: [line(1, 'raise', 80), line(2, 'fold', 0)] })} />)
    act(() => vi.advanceTimersByTime(10))
    expect([...document.querySelectorAll<HTMLElement>('[data-bet-key="1"] [data-chip]')].every((c) => c.style.opacity === '')).toBe(true)
    expect(layer().querySelectorAll('.tm-coin, .tm-ghost')).toHaveLength(0)
  })

  it('gathers the street into the pile, then deals the flop from the deck', () => {
    desktop()
    const seats = (bet: number) => [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet }), pokerSeat(2, { bet })]
    const preflop = pokerView({ street: 'preflop', board: [], pot: 160, seats: seats(80), history: [line(1, 'raise', 80), line(2, 'call', 80)], to_act: 0 })
    const { rerender } = render(<Live view={preflop} />)
    rerender(<Live view={pokerView({ street: 'flop', board: ['KS', '7D', 'QH'], pot: 160, seats: seats(0), history: [line(1, 'raise', 80), line(2, 'call', 80)] })} />)
    const flop = ['12:board-0', '12:board-1', '12:board-2'].map((key) => document.querySelector<HTMLElement>(`[data-card-key="${key}"]`)!)
    const pile = [...document.querySelectorAll<HTMLElement>('[data-reward="pile"] [data-chip]')]
    expect(flop.every((c) => c.style.opacity === '0')).toBe(true) // the board waits for the gather
    expect(pile.every((c) => c.style.opacity === '0')).toBe(true)
    act(() => vi.advanceTimersByTime(300))
    expect(layer().querySelectorAll('.tm-ghost [data-bet-key]')).toHaveLength(2) // both bets swirl to the pot
    act(() => vi.advanceTimersByTime(700))
    expect(pile.every((c) => c.style.opacity !== '0')).toBe(true)
    act(() => vi.advanceTimersByTime(800))
    expect(flop.every((c) => c.style.opacity === '')).toBe(true)
  })

  it('gathers my bet off the phone’s felt but leaves my blind’s marker to React, which drops it at the next hand', () => {
    // My bet and my marker share one element on the phone's felt: the bet may fly to the pot, the
    // element stays React's. Taking it away made React's next removal throw (removeChild).
    const seats = (bet: number) => [pokerSeat(0, { bet, chips: 940 }), pokerSeat(1, { bet }), pokerSeat(2, { folded: true, in_hand: false, cards: 0 }), pokerSeat(3, { folded: true, in_hand: false, cards: 0 })]
    const mine = () => document.querySelector('[data-reward="my-bet"]')
    const preflop = pokerView({ street: 'preflop', board: [], pot: 160, seats: seats(80), history: [line(1, 'call', 80)], to_act: 0 })
    const { rerender } = render(<Live view={preflop} />)
    rerender(<Live view={pokerView({ pot: 160, seats: seats(0), history: [line(1, 'call', 80), line(0, 'check', 0)] })} />)
    act(() => vi.advanceTimersByTime(300))
    expect(layer().querySelectorAll('.tm-ghost')).toHaveLength(2) // both bets swirl to the pot
    act(() => vi.advanceTimersByTime(1000))
    expect(mine()?.textContent).toBe('BB') // the marker is still on the felt
    const next = pokerView({ hand: 13, street: 'preflop', board: [], button: 1, small_blind: 2, big_blind: 3, pot: 0, seats: seats(0), history: [] })
    expect(() => rerender(<Live view={next} />)).not.toThrow()
    expect(mine()).toBeNull()
  })

  it('collects the old hand, deals the new one from the small blind round and turns my cards last', () => {
    desktop()
    const { rerender } = render(<Live view={pokerView({ hand: 12 })} />)
    const old = document.querySelector('[data-card-key="12:board-0"]')!
    rerender(<Live view={pokerView({ hand: 13, board: [], street: 'preflop', small_blind: 1, big_blind: 2,
      seats: [pokerSeat(0), pokerSeat(1, { bet: 20 }), pokerSeat(2, { bet: 40 })], you: { ...pokerView().you!, hole: ['2C', '3D'] } })} />)
    act(() => vi.advanceTimersByTime(10))
    expect(old.closest('.tm-ghost')).not.toBeNull() // the old board flies back to the deck
    const mine = document.querySelector<HTMLElement>('[data-card-key="13:me-0"]')!
    expect(mine.style.opacity).toBe('0')
    act(() => vi.advanceTimersByTime(1500))
    expect(mine.style.opacity).toBe('')
    expect(mine).toHaveClass('tc-down') // dealt face down...
    act(() => vi.advanceTimersByTime(1500))
    expect(mine.querySelector('.tc-in')).not.toBeNull() // ...and turned (the flip runs on GSAP's clock)
  })

  it('lets a bot act while the cards are dealt, without cutting the deal short', () => {
    desktop()
    const { rerender } = render(<Live view={pokerView({ hand: 12 })} />)
    const dealt = (history: PokerView['history']) => pokerView({ hand: 13, board: [], street: 'preflop', small_blind: 1, big_blind: 2, to_act: 0, history,
      seats: [pokerSeat(0), pokerSeat(1, { bet: 20 }), pokerSeat(2, { bet: 40 })], you: { ...pokerView().you!, hole: ['2C', '3D'] } })
    rerender(<Live view={dealt([])} />)
    act(() => vi.advanceTimersByTime(700)) // a bot acts 0.7 s later, mid-deal
    rerender(<Live view={dealt([{ seat: 1, kind: 'call', amount: 40, street: 'preflop', timed_out: false }])} />)
    expect(document.querySelector<HTMLElement>('[data-card-key="13:me-1"]')!.style.opacity).toBe('0') // still waiting its turn
    act(() => vi.advanceTimersByTime(1200))
    expect(document.querySelector<HTMLElement>('[data-card-key="13:me-1"]')!.style.opacity).toBe('')
  })

  it('leaves the view that ends a hand to the reward layer’s staging', () => {
    const { rerender } = render(<Live view={pokerView({ hand: 12 })} />)
    rerender(<Live view={pokerView({ hand: 13, board: [], last_hand: { hand: 12, board: ['KS', '7D', 'QH'], wild_index: null, inverted: false, shown: [], pots: [], deltas: [0, 0, 0], eliminated: [] } })} />)
    act(() => vi.advanceTimersByTime(10))
    expect(document.querySelectorAll('.reward-fx-layer .tm-ghost')).toHaveLength(0)
    expect(document.querySelector<HTMLElement>('[data-card-key="13:me-0"]')!.style.opacity).toBe('')
  })

  it('plays nothing on its first render: a table joined or rejoined mid-hand shows as it is', () => {
    desktop()
    render(<Live view={pokerView({ seats: [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet: 80 }), pokerSeat(2)], history: [line(1, 'raise', 80)] })} />)
    act(() => vi.advanceTimersByTime(10))
    expect(tags()).toEqual([])
    expect([...document.querySelectorAll<HTMLElement>('[data-chip], [data-card-key]')].every((el) => el.style.opacity === '')).toBe(true)
  })

  it('starts over when the window crosses the desktop breakpoint: nothing flies for the change, the next action moves the new table', () => {
    const seats = (bet: number) => [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet }), pokerSeat(2)]
    const { rerender } = render(<Live view={pokerView({ seats: seats(0), history: [] })} />) // the phone's table
    rerender(<Live view={pokerView({ seats: seats(0), history: [line(2, 'check', 0)] })} />) // its motion is under way
    act(() => vi.advanceTimersByTime(10))
    desktop()
    rerender(<Live view={pokerView({ seats: seats(0), history: [line(2, 'check', 0)] })} />)
    act(() => vi.advanceTimersByTime(10))
    expect(document.querySelector('[data-layout="wide"]')).not.toBeNull()
    expect(layer().querySelectorAll('.tm:not(.tm-tag)')).toHaveLength(0) // the phone's pill may still fade out
    expect(document.querySelector<HTMLElement>('[data-card-key="12:me-0"]')!.style.transform).toBe('')
    rerender(<Live view={pokerView({ seats: seats(80), history: [line(2, 'check', 0), line(1, 'raise', 80)] })} />)
    const chips = [...document.querySelectorAll<HTMLElement>('[data-bet-key="1"] [data-chip]')]
    expect(chips.length).toBeGreaterThan(0)
    expect(chips.every((c) => c.style.opacity === '0')).toBe(true) // waiting for their chips, on the table now shown
  })

  it('moves a spectator’s table too, from the seat that acted', () => {
    desktop()
    const seats = (bet: number) => [pokerSeat(0, { bet }), pokerSeat(1), pokerSeat(2)]
    const { rerender } = render(<Live view={pokerView({ you: null, seats: seats(0), history: [] })} />)
    rerender(<Live view={pokerView({ you: null, seats: seats(80), history: [line(0, 'raise', 80)] })} />)
    act(() => vi.advanceTimersByTime(30))
    expect(tags()).toEqual(['Apostou 80'])
    expect(layer().querySelectorAll('.tm-coin').length).toBeGreaterThan(0)
    act(() => vi.advanceTimersByTime(3000))
    expect([...document.querySelectorAll<HTMLElement>('[data-bet-key="0"] [data-chip]')].every((c) => c.style.opacity === '')).toBe(true)
  })

  it('leaves nothing behind when the table goes away mid-deal', () => {
    desktop()
    const { rerender, unmount } = render(<Live view={pokerView({ hand: 12 })} />)
    rerender(<Live view={pokerView({ hand: 13, board: [], street: 'preflop', small_blind: 1, big_blind: 2,
      seats: [pokerSeat(0), pokerSeat(1, { bet: 20 }), pokerSeat(2, { bet: 40 })], you: { ...pokerView().you!, hole: ['2C', '3D'] } })} />)
    act(() => vi.advanceTimersByTime(500))
    expect(drawn().length).toBeGreaterThan(0)
    unmount()
    expect(drawn()).toHaveLength(0)
    expect(() => act(() => vi.advanceTimersByTime(5000))).not.toThrow()
    expect(drawn()).toHaveLength(0)
  })

  it('catches up when it falls more than a second behind: the street that is still playing shows at once', () => {
    desktop()
    const seats = (bet: number) => [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet }), pokerSeat(2, { bet })]
    const { rerender } = render(<Live view={pokerView({ street: 'preflop', board: [], pot: 160, seats: seats(80), history: [], to_act: 0 })} />)
    rerender(<Live view={pokerView({ street: 'flop', board: ['KS', '7D', 'QH'], pot: 160, seats: seats(0), history: [] })} />)
    act(() => vi.advanceTimersByTime(100)) // the gather and the flop still have ~2.5 s to go
    const flop = ['12:board-0', '12:board-1', '12:board-2'].map((key) => document.querySelector<HTMLElement>(`[data-card-key="${key}"]`)!)
    expect(flop.every((c) => c.style.opacity === '0')).toBe(true)
    rerender(<Live view={pokerView({ street: 'turn', board: ['KS', '7D', 'QH', '2C'], pot: 160, seats: seats(0), history: [] })} />)
    expect(flop.every((c) => c.style.opacity === '')).toBe(true) // the flop is dropped, its cards shown
    expect(document.querySelector<HTMLElement>('[data-card-key="12:board-3"]')!.style.opacity).toBe('0') // the turn plays
    act(() => vi.advanceTimersByTime(4000))
    expect(document.querySelector<HTMLElement>('[data-card-key="12:board-3"]')!.style.opacity).toBe('')
  })

  it('leaves the board face up and the table unzoomed when a street cuts the last one short', () => {
    desktop()
    const seats = (bet: number) => [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet }), pokerSeat(2, { bet })]
    const { rerender } = render(<Live view={pokerView({ street: 'preflop', board: [], pot: 160, seats: seats(80), history: [], to_act: 0 })} />)
    rerender(<Live view={pokerView({ street: 'flop', board: ['KS', '7D', 'QH'], pot: 160, seats: seats(0), history: [] })} />)
    act(() => vi.advanceTimersByTime(1500)) // the flop lies face down, about to turn
    const stage = document.querySelector<HTMLElement>('[data-reward="stage"]')!
    gsap.set(stage, { scale: 1.07 }) // a camera push still under way
    rerender(<Live view={pokerView({ street: 'turn', board: ['KS', '7D', 'QH', '2C'], pot: 160, seats: seats(0), history: [] })} />)
    act(() => vi.advanceTimersByTime(8000))
    finishTweens()
    for (const key of ['12:board-0', '12:board-1', '12:board-2', '12:board-3']) {
      expect(document.querySelector(`[data-card-key="${key}"]`)).not.toHaveClass('tc-down')
    }
    expect(stage.style.transform).toBe('')
  })
})
