import type { PokerSeatView, PokerView } from '../../net/protocol'

/** Test fixtures: a poker view and its seats. */
export const pokerSeat = (seat: number, over: Partial<PokerSeatView> = {}): PokerSeatView => ({
  seat, chips: 980, eliminated: false, in_hand: true, folded: false, all_in: false, bet: 0, invested: over.bet ?? 0, wild: null, choosing: false,
  cards: 2, stats: { hands: 10, vpip: 3, pfr: 2, showdowns: 1 }, chaos_hand_size: 0, chaos_hand: null, pending_discard: false,
  ...over,
})

export function pokerView(over: Partial<PokerView> = {}): PokerView {
  return {
    game: 'poker', phase: 'betting', hand: 12, hand_limit: 30,
    blinds: { small: 20, big: 40, level: 3, doubled: false, next_level_in: 4 },
    button: 1, small_blind: 2, big_blind: 0, street: 'flop', board: ['KS', '7D', 'QH'], wild_index: null, inverted: false,
    pot: 240, pots: [{ amount: 240, eligible: [0, 1, 2] }], to_act: 0, current_bet: 80, min_raise_to: 160,
    seats: [
      pokerSeat(0, { bet: 0, chips: 1020, invested: 80 }), pokerSeat(1, { bet: 80, invested: 160 }),
      pokerSeat(2, { folded: true, in_hand: false, cards: 0 }),
    ],
    history: [], events: { active: [], pending: [] }, draft: { enabled: false, stake: null }, spies: [], spy: null,
    last_hand: null, recent_hands: [],
    you: {
      seat: 0, hole: ['AS', 'KH'], hand_rank: 'pair', chaos_hand: [], needs: [], legal: ['fold', 'call', 'raise', 'all_in'],
      playable_cards: [], to_call: 80, raise: { min: 160, max: 1020 }, spied: null, wild_choices: null,
    },
    ...over,
  }
}
