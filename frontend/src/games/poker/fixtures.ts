import type { PokerSeatView, PokerView } from '../../net/protocol'
import recorded from './fixtures/views.json'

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

/** The server's own views, played on the engine by backend/scripts/poker_view_fixtures.py (never edited by hand). */
export type Scenario = keyof typeof recorded
const SCENARIOS = recorded as unknown as Record<Scenario, { about: string; seat: number; steps: string[]; views: PokerView[] }>

/**
 * What the scenario's seat received after `step`: its name ("start", "1:call",
 * "2:play_card:poker.spy_card"; the first one, when a name repeats) or its index (negative counts from
 * the end; the last view by default). The view's old `spy` key comes back empty, as the server will
 * send the view once that key leaves: the table never reads it.
 */
export function served(name: Scenario, step: string | number = -1): PokerView {
  const scenario = SCENARIOS[name]
  const index = typeof step === 'number' ? (step < 0 ? scenario.views.length + step : step) : scenario.steps.indexOf(step)
  const view = scenario.views[index]
  if (!view) throw new Error(`${name} has no step ${step}`)
  return { ...view, spy: null }
}
