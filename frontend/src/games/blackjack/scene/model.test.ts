import { describe, expect, it } from 'vitest'
import type { BlackjackView } from '../../../net/protocol'
import { NAMES, type ScenarioName, SCENARIOS } from './harness'
import { EVENT, modelOf, rulesOf } from './model'

/** The first view of a scenario that shows something, at my seat. */
const at = (name: ScenarioName, pick: (v: BlackjackView) => boolean) => {
  const s = SCENARIOS[name], v = s.views.find(pick)
  expect(v, name).toBeDefined()
  return modelOf(v!, s.seat, NAMES)
}
const on = (id: string) => (v: BlackjackView) => v.events.active.some((e) => e.id === id)
const mine = (v: BlackjackView, seat = 2) => v.seats[seat]!.hands

describe('the rules and marks a view gives the table', () => {
  it('no event: the house rules, nothing marked', () => {
    const m = at('gala_activation', (v) => v.events.active.length === 0)
    expect(m.rules).toEqual({ gala: false, surrender: false, freeSplit: false, five: false, faceUp: null, mirror: false, joker: false })
    expect(m.marks).toEqual({ extraHands: 0, fiveLit: 0 })
  })

  it('each active event turns its rule on', () => {
    expect(at('gala_win', on(EVENT.gala)).rules.gala).toBe(true)
    expect(at('free_split_differ', on(EVENT.free)).rules.freeSplit).toBe(true)
    expect(at('joker_dealt', on(EVENT.joker)).rules.joker).toBe(true)
    const both = at('flag_and_five', (v) => v.events.active.length === 2).rules
    expect([both.surrender, both.five, both.gala]).toEqual([true, true, false])
  })

  it('the hole card shown: to all, to me, or not to me', () => {
    expect(at('face_up_all', (v) => v.dealer.hole_shown === 'all').rules.faceUp).toBe('all')
    expect(at('face_up_mine', (v) => v.dealer.hole_shown === 'you').rules.faceUp).toBe('you')
    // another seat sees it: my view says nothing, the table shows nothing
    expect(at('face_up_other', on(EVENT.faceUp)).rules.faceUp).toBe(null)
  })

  it("a free split's extra hands of mine each get a small circle", () => {
    expect(at('free_split_four', (v) => mine(v).length === 4).marks.extraHands).toBe(3)
    expect(at('free_split_differ', (v) => on(EVENT.free)(v) && mine(v).length === 2).marks.extraHands).toBe(1)
  })

  it("the five-card rule lights a dot per card of my hand in play", () => {
    expect(at('five_cards', (v) => on(EVENT.five)(v) && mine(v)[0]?.cards.length === 3).marks.fiveLit).toBe(3)
    expect(at('five_cards', (v) => on(EVENT.five)(v) && mine(v)[0]?.cards.length === 5).marks.fiveLit).toBe(5)
    // without the event no dot is lit, whatever my hand holds
    expect(at('gala_win', (v) => !on(EVENT.five)(v) && (mine(v)[0]?.cards.length ?? 0) >= 2).marks.fiveLit).toBe(0)
  })

  it('rulesOf reads a view alone (the boundary reprints from it)', () => {
    const v = SCENARIOS.flag_and_five.views.find((x) => x.events.active.length === 2)!
    expect(rulesOf(v)).toEqual(modelOf(v, 2, NAMES).rules)
  })
})
