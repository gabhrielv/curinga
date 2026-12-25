import { describe, expect, it } from 'vitest'
import type { SeatOutcomeView } from '../net/protocol'
import { detect, tierFor } from './detect'
import { last, seatOut, view } from './fixtures'

describe('tierFor', () => {
  it.each([
    [seatOut(10, 10), 1, false], [seatOut(15, 10, 'blackjack'), 2, true], [seatOut(15, 10), 2, false],
    [seatOut(20, 10), 3, false], [seatOut(0, 10), 0, false], [seatOut(-10, 10, 'lose'), 0, false], [seatOut(5, null), 1, false],
  ] as const)('%o is tier %i', (mine, tier, blackjack) => {
    expect(tierFor(mine)).toEqual({ tier, blackjack })
  })

  it('uses the seat delta over the initial bet for split hands with mixed results', () => {
    const split: SeatOutcomeView = { seat: 0, bet: 10, delta: 0, bonus: 0, hands: [
      { cards: ['8S', 'TD'], bet: 10, total: 18, outcome: 'win', cursed: false, cursed_at: null, delta: 10, doubled: false, toll: 0, joker_values: [], refund: 0, multiplier: 1 },
      { cards: ['8H', '9C'], bet: 10, total: 17, outcome: 'lose', cursed: false, cursed_at: null, delta: -10, doubled: false, toll: 0, joker_values: [], refund: 0, multiplier: 1 }] }
    expect(tierFor(split)).toEqual({ tier: 0, blackjack: false })
  })

  it('has no tier for spectators', () => {
    expect(tierFor(null)).toEqual({ tier: 0, blackjack: false })
  })
})

describe('detect', () => {
  it('never celebrates the first view (reconnect or late join)', () => {
    expect(detect(null, view({ last_round: last(1, seatOut(150, 100, 'blackjack')) }), 0)).toEqual([])
  })

  it('celebrates a newly settled round with my outcome and the balance before it', () => {
    const prev = view({ round: 1, seats: [{ ...view().seats[0]!, chips: 1000 }] })
    const next = view({ round: 2, last_round: last(1, seatOut(150, 100, 'blackjack')), seats: [{ ...view().seats[0]!, chips: 1150 }] })
    expect(detect(prev, next, 0)).toEqual([expect.objectContaining({ kind: 'round', tier: 2, blackjack: true, before: 1000 })])
  })

  it('spectators get the round staging but no personal events', () => {
    const prev = view({ round: 1, you: null })
    const next = view({ round: 2, you: null, last_round: last(1, seatOut(150, 100, 'blackjack')) })
    expect(detect(prev, next, null)).toEqual([expect.objectContaining({ kind: 'round', mine: null, tier: 0 })])
  })

  it('reports my bet, new cards, a bust, a collective card that comes into play and a won chaos card', () => {
    const base = view({ phase: 'playing', seats: [{ ...view().seats[0]!, bet: 10, hands: [{ cards: ['TS', '6H'], bet: 10, total: 16, soft: false, doubled: false, stood: false, busted: false, cursed: false, cursed_at: null, bust_pending: false, surrendered: false, refund: 0, joker_values: [], five_card: false, gala: 1, five_pays: 0, jokers_due: 0 }] }] })
    expect(detect(view(), view({ seats: [{ ...view().seats[0]!, bet: 10 }] }), 0)).toContainEqual({ kind: 'bet' })
    const hit = { ...base, seats: [{ ...base.seats[0]!, hands: [{ ...base.seats[0]!.hands[0]!, cards: ['TS', '6H', 'KC'], total: 26, busted: true }] }] }
    expect(detect(base, hit, 0)).toEqual(expect.arrayContaining([{ kind: 'deal' }, { kind: 'bust' }]))
    const announced = { ...base, events: { active: [{ id: 'blackjack.drunk_dealer', params: {}, owner: 1, remaining: 1 }] } }
    expect(detect(base, announced, 0)).toContainEqual({ kind: 'chaos', id: 'blackjack.drunk_dealer' })
    const won = { ...base, phase: 'over' as const, you: { ...base.you!, chaos_hand: ['blackjack.cursed_card'] } }
    expect(detect(base, won, 0)).toContainEqual({ kind: 'card_won', id: 'blackjack.cursed_card' })
  })

  it('does not report a chaos card played from my hand as won', () => {
    const before = view({ you: { ...view().you!, chaos_hand: ['blackjack.cursed_card', 'blackjack.drunk_dealer'] } })
    const after = view({ you: { ...view().you!, chaos_hand: ['blackjack.cursed_card'] } })
    expect(detect(before, after, 0)).toEqual([])
  })

  it('finds nothing when nothing changed', () => {
    expect(detect(view(), view(), 0)).toEqual([])
  })
})
