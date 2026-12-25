import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { play } from '../audio/sfx'
import type { SeatOutcomeView } from '../net/protocol'
import { tierFor } from './detect'
import { last, view } from './fixtures'
import { RewardLayer } from './RewardLayer'
import { useRewardStore } from './store'

vi.mock('../audio/sfx', () => ({ play: vi.fn(), tick: vi.fn(), chord: vi.fn(), clink: vi.fn(), boom: vi.fn(), fanfare: vi.fn(), sweep: vi.fn(), thump: vi.fn() }))

/** My seat's result with one hand of the wave's outcomes. */
const mine = (outcome: 'surrender' | 'five_card', delta: number, refund = 0): SeatOutcomeView => ({
  seat: 0, bet: 10, delta, bonus: 0,
  hands: [{ cards: outcome === 'five_card' ? ['2H', '3C', '4D', '5S', '2C'] : ['TS', '6H'], bet: 10, total: 16, outcome, cursed: false, cursed_at: null, delta, doubled: false, toll: 0, joker_values: [], refund, multiplier: 1 }],
})

describe("the wave's outcomes in the round's reward", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.mocked(play).mockClear() })
  afterEach(() => { vi.useRealTimers(); useRewardStore.getState().reset() })

  const stage = (out: SeatOutcomeView) => {
    const { rerender } = render(<RewardLayer view={view({ round: 1 })} seat={0} names={['Ana']} />)
    rerender(<RewardLayer view={view({ round: 2, last_round: last(1, out), seats: [{ ...view().seats[0]!, chips: 1000 + out.delta }] })} seat={0} names={['Ana']} />)
    act(() => vi.advanceTimersByTime(1500))
  }
  const finish = () => act(() => vi.advanceTimersByTime(8000))

  it('a five-card win reads "5 cartas" and celebrates as a win', () => {
    expect(tierFor(mine('five_card', 10)).tier).toBe(1)
    stage(mine('five_card', 10))
    expect(screen.getByText('5 cartas · +10')).toBeInTheDocument()
    finish()
    expect(play).not.toHaveBeenCalledWith('lose')
  })

  it('a surrender reads "Rendeu" with the half it cost, and plays neither a win nor a loss', () => {
    expect(tierFor(mine('surrender', -5, 5)).tier).toBe(0)
    stage(mine('surrender', -5, 5))
    expect(screen.getByText('Rendeu · −5')).toBeInTheDocument()
    finish()
    expect(play).not.toHaveBeenCalledWith('lose')
    expect(play).not.toHaveBeenCalledWith('win')
  })
})
