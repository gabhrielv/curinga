import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { play } from '../../audio/sfx'
import type { BlackjackView } from '../../net/protocol'
import { BlackjackTable } from './BlackjackTable'

vi.mock('../../audio/sfx', () => ({ play: vi.fn(), tick: vi.fn(), chord: vi.fn(), clink: vi.fn() }))

function view(dealer: string[], player: string[]): BlackjackView {
  return {
    game: 'blackjack', phase: 'playing', round: 1, total_rounds: 10, target: 21, dealer_threshold: 17, min_bet: 10,
    dealer: { cards: dealer, hidden: dealer.length ? 1 : 0, total: null, peeked: false, hole_shown: null },
    seats: [{ seat: 0, chips: 990, eliminated: false, bet: 10, chaos_hand_size: 0, chaos_hand: null, pending_discard: false,
      hands: player.length ? [{ cards: player, bet: 10, total: 0, soft: false, doubled: false, stood: false, busted: false, cursed: false, cursed_at: null, bust_pending: false, surrendered: false, refund: 0, joker_values: [], five_card: false, gala: 1, five_pays: 0, jokers_due: 0 }] : [] }],
    turn: null, events: { active: [] }, plays: [], draft: { enabled: false, stake: null }, shoe_remaining: 300, last_round: null, you: null,
  }
}

describe('BlackjackTable sounds', () => {
  beforeEach(() => vi.mocked(play).mockClear())

  it('plays the card sound when new cards land on the table, not on every render', () => {
    const { rerender } = render(<BlackjackTable view={view([], [])} names={['Ana']} rewards />)
    expect(play).not.toHaveBeenCalledWith('card')
    rerender(<BlackjackTable view={view(['9D'], ['TS', '6S'])} names={['Ana']} rewards />)
    expect(vi.mocked(play).mock.calls.filter(([sfx]) => sfx === 'card')).toHaveLength(1)
    rerender(<BlackjackTable view={view(['9D'], ['TS', '6S'])} names={['Ana']} rewards />)
    expect(vi.mocked(play).mock.calls.filter(([sfx]) => sfx === 'card')).toHaveLength(1)
    rerender(<BlackjackTable view={view(['9D'], ['TS', '6S', '2C'])} names={['Ana']} rewards />)
    expect(vi.mocked(play).mock.calls.filter(([sfx]) => sfx === 'card')).toHaveLength(2)
  })

  it('stays silent without the reward layer (a bare table)', () => {
    const { rerender } = render(<BlackjackTable view={view([], [])} names={['Ana']} />)
    rerender(<BlackjackTable view={view(['9D'], ['TS', '6S'])} names={['Ana']} />)
    expect(play).not.toHaveBeenCalled()
  })
})
