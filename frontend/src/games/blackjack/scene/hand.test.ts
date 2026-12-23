import { afterEach, describe, expect, it } from 'vitest'

import { makeTable, OWN_SCENARIOS, type OwnScenarioName, type Table } from './harness'
import { askHands, openHand } from './hand'
import * as bets from './bets'
import { chaosKey, faceDown, handKey } from './place'
import { PX, REFERENCE_SIZES } from './layout'

let t: Table | null = null
afterEach(() => { t?.ctl.dispose(); t = null })
const place = (name: OwnScenarioName, i: number, size: readonly [number, number] = [390, 844]) => {
  const s = OWN_SCENARIOS[name]
  t = makeTable({ seat: s.seat, size })
  t.scene.snap(s.views[i]!, s.seat, [])
  t.stage.skip()
  return t
}
/** A card's box on the 390 px stage: left, top, right, bottom, in design px. */
const boxOf = (table: Table, key: string) => {
  const c = table.scene.layout!, o = table.scene.world.cards.get(key)!
  const x = o.p[0] * PX + 195, y = c.H / 2 - o.p[2] * PX, w = 0.62 * o.s * PX, h = 0.87 * o.s * PX
  return { l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2, w, up: !faceDown(o.q), mint: o.mint, light: o.light }
}

describe('my chaos cards on the felt under the own-turn rules', () => {
  it.each(REFERENCE_SIZES)('lie face up beside my cards, each figure in sight, at %i x %i', (w, h) => {
    const table = place('play_two_types', 8, [w, h])
    const [a, b] = [boxOf(table, chaosKey(0)), boxOf(table, chaosKey(1))]
    for (const card of [a, b]) {
      expect(card.up).toBe(true)
      expect(card.w).toBeGreaterThanOrEqual(42)
      // playable on my turn: mint
      expect(card.mint).toBeCloseTo(0.55)
    }
    // the second lies lower and over the first, whose figure (its upper half) still shows
    expect(b.t - a.t).toBeGreaterThan((a.b - a.t) * 0.4)
    // clear of my hand
    const seat = table.scene.model!.me
    expect(a.r).toBeLessThan(boxOf(table, handKey(seat, 0, 0)).l)
  })

  it('off my turn they stay face up, without the mint', () => {
    const card = boxOf(place('gala_win', 6), chaosKey(0))
    expect(card.up).toBe(true)
    expect(card.mint).toBe(0)
  })

  it('a tap opens them side by side between the crupiê and my hand, and closes them again', () => {
    const table = place('play_two_types', 8), c = table.scene.layout!
    const rest = boxOf(table, chaosKey(0))
    openHand(table.stage, true)
    table.stage.skip()
    const [a, b] = [boxOf(table, chaosKey(0)), boxOf(table, chaosKey(1))]
    for (const card of [a, b]) {
      expect(card.w).toBeCloseTo(98, 0)
      expect(card.t).toBeGreaterThan(c.px.plateY)
      expect(card.b).toBeLessThan(c.px.meTop)
    }
    expect(b.l - a.r).toBeCloseTo(10, 0)
    openHand(table.stage, false)
    table.stage.skip()
    expect(boxOf(table, chaosKey(0)).l).toBeCloseTo(rest.l, 3)
  })

  it('the one I read stands at the left, the others go back to the felt', () => {
    const table = place('play_two_types', 8)
    const rest = boxOf(table, chaosKey(1))
    openHand(table.stage, true)
    bets.pick(table.stage, 0)
    table.stage.skip()
    const read = boxOf(table, chaosKey(0))
    expect(read.l).toBeCloseTo(14, 0)
    expect(read.w).toBeCloseTo(104, 0)
    expect(boxOf(table, chaosKey(1)).l).toBeCloseTo(rest.l, 3)
  })

  it('stay open from a round to the next, and close when the hand changes', () => {
    const table = place('gala_win', 6), s = OWN_SCENARIOS.gala_win
    openHand(table.stage, true)
    table.scene.snap(s.views[8]!, s.seat, [])
    expect(table.scene.table!.open).toBe(true)
    table.scene.snap(s.views[9]!, s.seat, [])
    expect(table.scene.table!.open).toBe(false)
  })

  it('asked which hand, the ones that can take the card light in mint and the others dim', () => {
    const table = place('gala_split_choice', 10), seat = table.scene.model!.me
    askHands(table.stage, [1])
    table.stage.skip()
    const card = (hand: number) => boxOf(table, handKey(seat, hand, 0))
    expect(card(1).mint).toBeCloseTo(0.8)
    expect(card(0).mint).toBeCloseTo(0)
    expect(card(0).light).toBeLessThan(card(1).light - 0.5)
    askHands(table.stage, null)
    table.stage.skip()
    expect(card(1).mint).toBeCloseTo(0)
  })
})
