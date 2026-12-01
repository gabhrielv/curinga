import type { BlackjackView, LastRound, SeatOutcomeView } from '../net/protocol'

/** Test fixtures shared by the reward tests. */
export const seatOut = (delta: number, bet: number | null, outcome: 'win' | 'blackjack' | 'lose' = 'win'): SeatOutcomeView =>
  ({ seat: 0, bet, delta, hands: [{ cards: ['TS', '9H'], bet: bet ?? 0, total: 19, outcome, cursed: false, cursed_at: null, delta, doubled: false, toll: 0, joker_values: [], refund: 0 }] })

export function view(over: Partial<BlackjackView> = {}): BlackjackView {
  return {
    game: 'blackjack', phase: 'betting', round: 2, total_rounds: 10, target: 21, dealer_threshold: 17, min_bet: 10,
    dealer: { cards: [], hidden: 0, total: null, peeked: false, hole_shown: null }, turn: null, events: { active: [], pending: [] }, draft: { enabled: false, stake: null },
    shoe_remaining: 300, last_round: null,
    seats: [{ seat: 0, chips: 1000, eliminated: false, bet: null, hands: [], insurance_uses: 0, chaos_hand_size: 0, chaos_hand: null, pending_discard: false }],
    you: { seat: 0, chaos_hand: [], legal: ['bet'], playable_cards: [], bet_limits: { min: 10, max: 1000 }, card_choices: [] },
    ...over,
  }
}

export const last = (round: number, mine: SeatOutcomeView): LastRound => ({
  round, deltas: [mine.delta], dealer_total: 26, dealer_busted: true,
  dealer: { cards: ['KC', '7D', '9S'], total: 26, busted: true, natural: false, peeked: false }, seats: [mine], win_multiplier: 1,
})
