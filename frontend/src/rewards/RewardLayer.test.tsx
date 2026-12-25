import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../design/motion'
import { last, seatOut, view } from './fixtures'
import { RewardLayer } from './RewardLayer'
import { useRewardStore } from './store'

describe('RewardLayer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    setUserReducedMotion(null)
    useRewardStore.getState().reset()
  })

  it('stages a blackjack: the word, the amount, then the real balance', () => {
    const prev = view({ round: 1 })
    const next = view({ round: 2, last_round: last(1, seatOut(150, 100, 'blackjack')), seats: [{ ...view().seats[0]!, chips: 1150 }] })
    const { rerender } = render(<RewardLayer view={prev} seat={0} names={['Ana']} />)
    rerender(<RewardLayer view={next} seat={0} names={['Ana']} />)
    expect(useRewardStore.getState().held).toBe(1000) // the plaque never flashes the new balance early
    act(() => vi.advanceTimersByTime(1500))
    expect(screen.getByText('Blackjack')).toBeInTheDocument()
    expect(screen.getByText('+150')).toBeInTheDocument()
    expect(screen.getByText('Dealer estourou com 26')).toBeInTheDocument()
    expect(useRewardStore.getState().held).toBe(1000)
    act(() => vi.advanceTimersByTime(6000))
    expect(screen.queryByText('Blackjack')).toBeNull()
    expect(useRewardStore.getState().held).toBeNull()
  })

  it('skips to the end when the staging is tapped', () => {
    const { rerender } = render(<RewardLayer view={view({ round: 1 })} seat={0} names={['Ana']} />)
    rerender(<RewardLayer view={view({ round: 2, last_round: last(1, seatOut(20, 10)) })} seat={0} names={['Ana']} />)
    act(() => vi.advanceTimersByTime(100))
    act(() => screen.getByRole('button', { name: 'Pular' }).click())
    act(() => vi.advanceTimersByTime(50))
    expect(useRewardStore.getState().held).toBeNull()
    expect(screen.queryByRole('button', { name: 'Pular' })).toBeNull()
    expect(screen.queryByText('+20')).toBeNull()
  })

  it('is busy while a staging plays, so the victory screen can wait for it', () => {
    const { rerender } = render(<RewardLayer view={view({ round: 1 })} seat={0} names={['Ana']} />)
    expect(useRewardStore.getState().busy).toBe(false)
    rerender(<RewardLayer view={view({ round: 2, last_round: last(1, seatOut(20, 10)) })} seat={0} names={['Ana']} />)
    expect(useRewardStore.getState().busy).toBe(true)
    act(() => vi.advanceTimersByTime(8000))
    expect(useRewardStore.getState().busy).toBe(false)
  })

  it('queues events that arrive while one plays', () => {
    const r1 = view({ round: 2, last_round: last(1, seatOut(20, 10)) })
    const r2 = { ...r1, events: { active: [{ id: 'blackjack.drunk_dealer', params: {}, owner: 1, remaining: 1 }] } }
    const { rerender } = render(<RewardLayer view={view({ round: 1 })} seat={0} names={['Ana']} />)
    rerender(<RewardLayer view={r1} seat={0} names={['Ana']} />)
    rerender(<RewardLayer view={r2} seat={0} names={['Ana']} />)
    act(() => vi.advanceTimersByTime(8000))
    expect(useRewardStore.getState().played).toEqual(['round', 'chaos'])
  })

  it('shows results at once with reduced motion', () => {
    setUserReducedMotion(true)
    const { rerender } = render(<RewardLayer view={view({ round: 1 })} seat={0} names={['Ana']} />)
    rerender(<RewardLayer view={view({ round: 2, last_round: last(1, seatOut(400, 100)) })} seat={0} names={['Ana']} />)
    expect(useRewardStore.getState().held).toBeNull()
    act(() => vi.advanceTimersByTime(10))
    expect(screen.getByText('+400')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1500))
    expect(useRewardStore.getState().held).toBeNull()
  })

  it('tells spectators how every seat did, without celebrating anyone', () => {
    const outcome = last(1, seatOut(-10, 10, 'lose'))
    const { rerender } = render(<RewardLayer view={view({ round: 1, you: null })} seat={null} names={['Ana']} />)
    rerender(<RewardLayer view={view({ round: 2, you: null, last_round: outcome })} seat={null} names={['Ana']} />)
    act(() => vi.advanceTimersByTime(1500))
    expect(screen.getByText('Ana −10')).toBeInTheDocument()
    expect(useRewardStore.getState().held).toBeNull()
  })

  it('names the curse on a cursed hand and shows what it paid, even nothing', () => {
    const cursed = { seat: 0, bet: 10, delta: 0, bonus: 0, hands: [{ cards: ['TS', '9H'], bet: 10, total: 19, outcome: 'win' as const, cursed: true, cursed_at: 1, delta: 0, doubled: false, toll: 10, joker_values: [], refund: 0, multiplier: 1 }] }
    const { rerender } = render(<RewardLayer view={view({ round: 1 })} seat={0} names={['Ana']} />)
    rerender(<RewardLayer view={view({ round: 2, last_round: last(1, cursed) })} seat={0} names={['Ana']} />)
    act(() => vi.advanceTimersByTime(1500))
    expect(screen.getByText('Ganhou · Amaldiçoada · 0')).toBeInTheDocument()
  })
})
