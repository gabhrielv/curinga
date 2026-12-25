import { describe, expect, it } from 'vitest'
import type { HouseView, LastHand, PokerChaosPlay, ShownHand } from '../../net/protocol'
import { everyServedView, pokerView } from './fixtures'

/** Every key path in a value ("seats[].wild", "you.spied.card"); arrays by their items. */
function paths(value: unknown, at = '', out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) paths(item, `${at}[]`, out)
  else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      out.add(`${at}.${key}`)
      paths(item, `${at}.${key}`, out)
    }
  }
  return out
}

// A PokerView with every optional and nullable part filled in, checked by the type checker.
const play: PokerChaosPlay = { id: 'poker.spy_card', params: {}, owner: 1, remaining: 1, street: 'preflop', at: 2, upgraded: false }
const shown: ShownHand = { seat: 0, cards: ['AS', 'KD'], rank: 'pair', best: ['AS', 'KD', '7H', '7C', '9D'], wild: '7H', wild_as: 'AS', wild2: null, wild2_as: null, stepped: true, stepped_rank: 'two_pair', step_sank: true }
const last: LastHand = {
  hand: 3, board: ['7H', '7C', '2S', '9D', '4C'], inverted: false, shown: [shown],
  pots: [{ amount: 40, winners: [1], eligible: [0, 1], shares: [40] }], deltas: [-20, 20], eliminated: [], refunds: [{ seat: 0, amount: 10 }],
}
const house: HouseView = {
  debt: 12_000, limit: 50_000, price: 1_000, asked: 1, steps: 0, hold: 3, why_not: 'offer', pay: ['debt'], purse: null,
  offer: [{ card_id: 'poker.gag', playable: false }], can_swap: false, next_step: 1_000, shown: 2,
  cards: [{ rarity: 'common', percent: 70, cards: ['poker.gag'] }],
}
const typed = pokerView({
  history: [{ seat: 1, kind: 'call', amount: 20, street: 'preflop', timed_out: false }],
  events: { active: [play] }, spies: [{ spy: 1, target: 2, both: false }], last_hand: last, recent_hands: [last],
  cap: { owner: 1, amount: 60, hand: false },
  you: {
    ...pokerView().you!, chaos_hand: ['poker.spy_card'], needs: [{ card: ['AC'], card2: ['KC'], target: [0], hole: ['AS'] }],
    spied: { seat: 2, card: '9D', index: 1, both: false, cards: ['9D'] }, xray: [{ card: 'JH', coming: true }], house, peeked: 0,
  },
})

describe('the recorded server views', () => {
  it('have exactly the keys of the PokerView type, no more and no fewer', () => {
    const served = new Set<string>()
    for (const view of everyServedView()) paths(view, '', served)
    expect([...served].sort()).toEqual([...paths(typed)].sort())
  })
})
