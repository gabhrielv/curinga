import { describe, expect, it } from 'vitest'
import { pokerSeat, pokerView, served } from '../games/poker/fixtures'
import type { LastHand } from '../net/protocol'
import { detectPoker, matchingCards, rungForHand } from './pokerDetect'

const hand = (over: Partial<LastHand> = {}): LastHand => ({
  hand: 12, board: ['KS', '7D', 'QH', '2C', '9S'], inverted: false,
  shown: [{ seat: 0, cards: ['AS', 'KH'], rank: 'pair', best: ['KS', 'KH', 'AS', 'QH', '9S'], wild: null, wild_as: null, wild2: null, wild2_as: null, stepped: false, stepped_rank: null, step_sank: false }],
  pots: [{ amount: 400, winners: [0], eligible: [0, 1], shares: [400] }], deltas: [200, -200, 0], eliminated: [], refunds: [],
  ...over,
})

describe('rungForHand', () => {
  const shown = (rank: LastHand['shown'][number]['rank']) => hand({ shown: [{ seat: 0, cards: ['AS', 'KH'], rank, best: [], wild: null, wild_as: null, wild2: null, wild2_as: null, stepped: false, stepped_rank: null, step_sank: false }] })
  it.each([
    [hand({ shown: [] }), 1000, 1, null], // everyone folded: the most common win
    [shown('high_card'), 1000, 2, null],
    [hand(), 1000, 2, null], // a pair
    [shown('two_pair'), 1000, 3, null],
    [shown('three_of_a_kind'), 1000, 3, null],
    [shown('straight'), 1000, 4, null],
    [shown('flush'), 1000, 4, null],
    [shown('full_house'), 1000, 5, null],
    [shown('four_of_a_kind'), 1000, 5, null],
    [shown('straight_flush'), 1000, 6, null],
    [shown('five_of_a_kind'), 1000, 6, null],
    [hand(), 400, 2, null], // half my stack is no longer a rung of its own
    [hand(), 200, 3, { kind: 'doubled' }], // doubled up: one rung up
    [hand({ eliminated: [1] }), 1000, 3, { kind: 'knockout', seats: [1] }], // my pot knocked seat 1 out
    [shown('five_of_a_kind'), 200, 6, { kind: 'doubled' }], // the top rung stays the top
    [hand({ deltas: [-200, 200, 0] }), 1000, 0, null],
  ] as const)('%#: rung %i', (last, before, rung, banner) => {
    const got = rungForHand(last, 0, before)
    expect(got.rung).toBe(rung)
    expect(got.banner).toEqual(banner)
  })

  it('has no rung for spectators and names my shown hand', () => {
    expect(rungForHand(hand(), null, 1000)).toEqual({ rung: 0, delta: 0, rank: null, banner: null })
    expect(rungForHand(hand(), 0, 1000).rank).toBe('pair')
  })
})

describe('detectPoker', () => {
  it('never celebrates the first view', () => {
    expect(detectPoker(null, pokerView({ last_hand: hand() }), 0)).toEqual([])
  })

  it('stages a finished hand with my stack before it, past the next hand’s blind', () => {
    const prev = pokerView({ hand: 12, board: ['KS', '7D', 'QH'] })
    const next = pokerView({ hand: 13, board: [], last_hand: hand(), seats: [pokerSeat(0, { chips: 1180, bet: 20 })] })
    expect(detectPoker(prev, next, 0)).toEqual([
      expect.objectContaining({ kind: 'hand', dealt: 3, rung: 2, delta: 200, before: 1000, rank: 'pair', banner: null, runOut: true }),
    ])
  })

  it('stages every hand that finished since the last view, oldest first, each from my stack before it', () => {
    const prev = pokerView({ hand: 12, board: ['KS', '7D', 'QH'], last_hand: hand({ hand: 11 }) })
    const h12 = hand({ hand: 12, deltas: [200, -200, 0] })
    const h13 = hand({ hand: 13, board: ['2C', '3D', '4H', '5S', '6C'], shown: [], deltas: [-20, 20, 0], pots: [{ amount: 40, winners: [1], eligible: [0, 1], shares: [40] }] })
    const next = pokerView({ hand: 14, board: [], last_hand: h13, recent_hands: [hand({ hand: 11 }), h12, h13], seats: [pokerSeat(0, { chips: 1160, bet: 20 })] })
    const staged = detectPoker(prev, next, 0).filter((e) => e.kind === 'hand')
    expect(staged.map((e) => e.kind === 'hand' && [e.last.hand, e.before, e.dealt, e.runOut])).toEqual([[12, 1000, 3, true], [13, 1200, 0, true]])
  })

  it('marks a hand that ended on the river as no run-out', () => {
    const prev = pokerView({ hand: 12, board: ['KS', '7D', 'QH', '2C', '9S'] })
    const next = pokerView({ hand: 13, board: [], last_hand: hand(), seats: [pokerSeat(0, { chips: 1180, bet: 20 })] })
    expect(detectPoker(prev, next, 0)).toEqual([expect.objectContaining({ kind: 'hand', dealt: 5, runOut: false })])
  })

  it('answers chips, folds and all-ins at once during a hand', () => {
    const prev = pokerView()
    const raised = pokerView({ seats: [pokerSeat(0, { bet: 160 }), prev.seats[1]!, prev.seats[2]!] })
    expect(detectPoker(prev, raised, 0)).toEqual([{ kind: 'chips' }])
    const folded = pokerView({ seats: [pokerSeat(0, { folded: true }), prev.seats[1]!, prev.seats[2]!] })
    expect(detectPoker(prev, folded, 0)).toEqual([{ kind: 'fold' }])
    const shoved = pokerView({ seats: [prev.seats[0]!, pokerSeat(1, { all_in: true, bet: 980, chips: 0 }), prev.seats[2]!] })
    expect(detectPoker(prev, shoved, 0)).toEqual([{ kind: 'all_in', seat: 1 }])
  })

  it('a new active card plays the chaos sound once (server views)', () => {
    const start = served('spy_multiway', 'start')
    const played = served('spy_multiway', '1:play_card:poker.spy_card')
    const called = served('spy_multiway', '1:call')
    expect(detectPoker(start, played, 1)).toEqual([{ kind: 'chaos', id: 'poker.spy_card' }])
    expect(detectPoker(played, called, 1).filter((e) => e.kind === 'chaos')).toEqual([])
    // A second Coringa, from another seat, is a new card too.
    const mine = served('wild_on_the_flop', '2:play_card:poker.wild_card')
    const theirs = served('wild_on_the_flop', '0:play_card:poker.wild_card')
    expect(detectPoker(served('wild_on_the_flop', '0:check'), mine, 2)).toEqual([{ kind: 'chaos', id: 'poker.wild_card' }])
    expect(detectPoker(served('wild_on_the_flop', '2:check'), theirs, 2)).toEqual([{ kind: 'chaos', id: 'poker.wild_card' }])
    // The same card from the same seat in the next hand is played again.
    expect(detectPoker(played, { ...played, hand: played.hand + 1 }, 1)).toEqual([{ kind: 'chaos', id: 'poker.spy_card' }])
  })
})

describe('matchingCards', () => {
  it('counts the shown seat’s own wild with the cards it pairs up with (server views)', () => {
    // Seat 0: AS KD with 7H as its wild, so a pair of aces (7H stands for an ace; the board's 7C is a kicker).
    // Seat 1: QH QC with 2S as its wild, over the board's 7H 7C: a full house, every card in it.
    const [mine, theirs] = served('showdown_two_wilds').last_hand!.shown
    expect(matchingCards(mine!)).toEqual(['AS', '7H'])
    expect(matchingCards(theirs!)).toEqual(['QH', 'QC', '7H', '7C', '2S'])
    expect(matchingCards({ ...theirs!, wild: null })).toEqual(['QH', 'QC', '7H', '7C'])
  })

  it('joins my wild to the biggest group, making trips of a pair', () => {
    const trips = { seat: 0, cards: ['KH', '4D'], rank: 'three_of_a_kind' as const, best: ['KH', 'KS', '9C', 'QD', '4D'], wild: '9C', wild_as: 'KC', wild2: null, wild2_as: null, stepped: false, stepped_rank: null, step_sank: false }
    expect(matchingCards(trips)).toEqual(['KH', 'KS', '9C'])
  })
})
