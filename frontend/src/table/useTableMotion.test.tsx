import { render, screen } from '@testing-library/react'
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
const desktop = () => vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === DESKTOP, addEventListener: () => {}, removeEventListener: () => {} })))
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

  it('tells the actions even under reduced motion, without moving them', () => {
    setUserReducedMotion(true)
    const { rerender } = render(<Live view={pokerView({ history: [] })} />)
    rerender(<Live view={pokerView({ history: [line(1, 'raise', 300)] })} />)
    act(() => vi.advanceTimersByTime(10))
    expect(tags()).toEqual(['Apostou 300'])
  })

  it('stays still on a replay', () => {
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
})
