import { render, screen } from '@testing-library/react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../design/motion'
import { pokerView } from '../games/poker/fixtures'
import { PokerTable } from '../games/poker/PokerTable'
import type { PokerView } from '../net/protocol'

const NAMES = ['ana', 'A Rocha', 'bia']
type Line = PokerView['history'][number]
const line = (seat: number, kind: string, amount: number, timed_out = false): Line => ({ seat, kind, amount, street: 'flop', timed_out })
const tags = () => [...document.querySelectorAll('.reward-fx-layer .tm-tag')].map((el) => el.textContent)

function Live({ view }: { view: PokerView }) {
  return <PokerTable view={view} names={NAMES} onAction={() => {}} rewards={<span />} />
}

describe('the table’s motion layer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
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
})
