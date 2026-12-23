import { describe, expect, it } from 'vitest'
import type { BlackjackView } from '../../../net/protocol'
import { NAMES, type ScenarioName, SCENARIOS } from './harness'
import { EVENT, marksLeft, modelOf, rulesOf } from './model'

/** The first view of a scenario that shows something, at my seat. */
const at = (name: ScenarioName, pick: (v: BlackjackView) => boolean) => {
  const s = SCENARIOS[name], v = s.views.find(pick)
  expect(v, name).toBeDefined()
  return modelOf(v!, s.seat, NAMES)
}
const played = (id: string) => (v: BlackjackView) => v.plays.some((p) => p.id === id)
const mine = (v: BlackjackView, seat = 2) => v.seats[seat]!.hands

describe("the rules and marks a view gives my circle: a card is its player's alone", () => {
  it('no card played: the house rules, nothing marked', () => {
    const m = at('gala_win', (v) => v.phase === 'betting')
    expect(m.rules).toEqual({ gala: false, freeSplit: false, five: false, mirror: false })
    expect(m.marks).toEqual({ extraHands: 0, fiveLit: 0, gala: null, hands: 0 })
  })

  it('each card of mine turns its own rule on', () => {
    expect(at('gala_win', played(EVENT.gala)).rules).toEqual({ gala: true, freeSplit: false, five: false, mirror: false })
    expect(at('free_split_4', played(EVENT.free)).rules).toEqual({ gala: false, freeSplit: true, five: false, mirror: false })
    expect(at('five_win', played(EVENT.five)).rules).toEqual({ gala: false, freeSplit: false, five: true, mirror: false })
    expect(at('play_two_types', (v) => v.plays.length === 2).rules).toEqual({ gala: true, freeSplit: false, five: false, mirror: true })
  })

  it('my gala marks the hand I chose', () => {
    const m = at('gala_split_choice', played(EVENT.gala))
    expect([m.rules.gala, m.marks.gala, m.marks.hands]).toEqual([true, 0, 2])
  })

  it("another's gala is a figure on their medallion, and none of my rules", () => {
    const m = at('gala_bot', played(EVENT.gala)), theirs = m.seats.filter((s) => s.marks.length)
    expect(theirs.map((s) => [s.seat, s.marks])).toEqual([[1, [EVENT.gala]]])
    expect([m.rules.gala, m.marks.gala]).toEqual([false, null])
  })

  it('the hole card is frosted for me alone, and only when the card was mine', () => {
    const me = at('faceup_mine', played(EVENT.faceUp))
    expect([me.dealer.frost, me.dealer.cards[1] !== null, me.rules.mirror]).toEqual([true, true, true])
    const other = at('faceup_bot', played(EVENT.faceUp))
    expect([other.dealer.frost, other.dealer.cards[1], other.rules.mirror]).toEqual([false, null, false])
  })

  it("a free split's extra hands of mine each get a small circle", () => {
    expect(at('free_split_4', (v) => mine(v).length === 4).marks.extraHands).toBe(3)
    expect(at('free_split_4', (v) => mine(v).length === 2).marks.extraHands).toBe(1)
    // a plain split has none
    expect(at('split_both_win', (v) => mine(v).length === 2).marks.extraHands).toBe(0)
  })

  it('the five-card rule lights a dot per card of my hand', () => {
    expect(at('five_win', (v) => played(EVENT.five)(v) && mine(v)[0]?.cards.length === 3).marks.fiveLit).toBe(3)
    // without the card no dot is lit, whatever my hand holds
    expect(at('gala_win', (v) => played(EVENT.gala)(v) && (mine(v)[0]?.cards.length ?? 0) >= 2).marks.fiveLit).toBe(0)
  })

  it('rulesOf reads a view alone', () => {
    const v = SCENARIOS.play_two_types.views.find((x) => x.plays.length === 2)!
    expect(rulesOf(v, 2)).toEqual(modelOf(v, 2, NAMES).rules)
  })

  it('only the cards that last leave a figure, the Curinga until its card is drawn', () => {
    expect(marksLeft([EVENT.flag, EVENT.insurance, EVENT.moving, EVENT.five], [])).toEqual([EVENT.five])
    expect(marksLeft([EVENT.joker], [{ jokersDue: 1 }])).toEqual([EVENT.joker])
    expect(marksLeft([EVENT.joker], [{ jokersDue: 0 }])).toEqual([])
  })
})
