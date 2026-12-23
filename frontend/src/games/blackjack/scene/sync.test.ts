import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Q } from '../../kit/render/math'
import { touching } from '../../kit/scene/fit'
import { footprints } from './fit'
import { CARD_L, CARD_W, REFERENCE_SIZES } from './layout'
import { buildDraws, cardItem } from './build'
import type { BlackjackView } from '../../../net/protocol'
import type { CardObj } from '../../kit/scene/world'
import { expected, makeScene, makeTable, NAMES, SCENARIOS, type ScenarioName, tableOf, type Table, WORDS } from './harness'
import { dealerKey, dealerPose, faceCell, faceDown, handKey, jokerValueOf, STAKE_KEY, stagePose, stakePose } from './place'
import { myLines } from './labels'
import { printLines } from './print'

beforeEach(() => { vi.useFakeTimers(); gsap.ticker.remove(gsap.updateRoot) })
afterEach(() => {
  gsap.globalTimeline.clear()
  gsap.globalTimeline.timeScale(1)
  gsap.ticker.add(gsap.updateRoot)
  vi.useRealTimers()
})

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }
/** Microtasks until the controller is idle (reduced motion stages without any time passing). */
const idle = async (t: Table) => { for (let i = 0; i < 2000 && t.ctl.busy; i++) await Promise.resolve() }
const steps = (t: Table, step: string) => t.beats.filter((b) => b.step === step)
const names = Object.keys(SCENARIOS) as ScenarioName[]
/** A card's turn about the vertical, from its pose. */
const yawOf = (q: [number, number, number, number]) => { const ax = Q.rot(q, [1, 0, 0]); return Math.atan2(-ax[2], ax[0]) }
const table = (name: ScenarioName, o: Parameters<typeof makeTable>[0] = {}) => {
  const sc = SCENARIOS[name]
  return { sc, t: makeTable({ seat: sc.seat, ...o }), views: sc.views }
}

describe('the controller stages each view on the table', () => {
  it('ends every scenario with the table equal to its last view', async () => {
    for (const name of names) {
      const { sc, t, views } = table(name)
      await t.feed(views, (i) => {
        expect(tableOf(t.scene), `${name} view ${i} (${sc.steps[i]})`).toEqual(expected(views[i]!, sc.seat))
      })
      // no staging went wrong on the way (the controller would place the view anyway)
      expect(steps(t, 'error').map((b) => b.text), name).toEqual([])
      t.ctl.dispose()
    }
  }, 60_000) // every scenario in one test: long on a busy machine

  it('stages the dealer and the settlement from last_round and ends equal to the next round\'s view', async () => {
    const { t, views } = table('dealer_bust')
    await t.feed(views.slice(0, -1))
    t.beats.length = 0
    const end = views.at(-1)!
    await t.feed([end])
    const last = end.last_round!
    expect(steps(t, 'hole').map((b) => b.cards)).toEqual([[last.dealer.cards[1]]])
    expect(steps(t, 'dealer').map((b) => b.cards![0])).toEqual(last.dealer.cards.slice(2))
    expect(steps(t, 'dealerBust')).toHaveLength(1)
    // every other seat's result on its plate, then mine, then the sweep
    expect(steps(t, 'result').map((b) => b.text)).toEqual(last.seats.filter((s) => s.seat !== 2).map((s) => `s${s.seat}:${s.delta}`))
    const order = t.beats.map((b) => b.step)
    expect(order.indexOf('hole')).toBeLessThan(order.indexOf('dealer'))
    expect(order.lastIndexOf('result')).toBeLessThan(order.indexOf('mine'))
    expect(order.indexOf('mine')).toBeLessThan(order.indexOf('sweep'))
    // my balance runs from my chips less my bet to what the next round's view says
    expect(t.balances).toEqual([[views.at(-2)!.seats[2]!.chips - 50, end.seats[2]!.chips]])
    expect(tableOf(t.scene)).toEqual(expected(end, 2))
  })

  it('the round\'s last action is staged from last_round before the crupiê plays', async () => {
    const { t, views } = table('hit_stand_win')
    await t.feed(views.slice(0, 13))
    t.beats.length = 0
    await t.feed([views[13]!]) // seat 5 stands on 19: the round ends in the same view
    const order = t.beats.map((b) => `${b.step}:${b.text ?? ''}`)
    expect(order).toContain('say:s5:stand 19')
    expect(order.indexOf('say:s5:stand 19')).toBeLessThan(order.findIndex((x) => x.startsWith('hole')))
  })

  it('snaps a backlog to the newest view', async () => {
    const { t, views } = table('hit_stand_win')
    await t.feed(views.slice(0, 7))
    t.beats.length = 0
    for (const v of views.slice(7)) t.ctl.apply(v, {})
    await t.playAll()
    // one view was being staged when the rest arrived; the rest were snapped at once
    expect(steps(t, 'snap')).toHaveLength(1)
    expect(steps(t, 'hit')).toHaveLength(0)
    expect(tableOf(t.scene)).toEqual(expected(views.at(-1)!, 2))
    expect(t.live.some((l) => l.includes('"kind":"result"') && l.includes('"seat":2'))).toBe(true)
  })

  it('gives me my turn within 1.5 s of the view that asks me, except for the deal and the peek', async () => {
    const { t, views } = table('others_hit_double_bust_split')
    await t.feed(views.slice(0, 7))
    t.beats.length = 0
    // seat 0 hits, stands, seat 1 doubles, a view every 0.05 s: then it is my turn
    for (const v of views.slice(7, 10)) { t.ctl.apply(v, {}); await t.tick(0.05) }
    await t.tick(1.45)
    const early = t.ctl.myDecision
    await t.tick(0.1)
    expect(early || t.ctl.myDecision).toBe(true)
    expect(t.ctl.myDecision).toBe(true)
    expect(steps(t, 'snap')).toHaveLength(0)

    // the deal and the peek are not cut: hit_stand_win deals, seats 0 and 1 stand, then I decide
    const b = table('hit_stand_win')
    await b.t.feed(b.views.slice(0, 6))
    for (const v of b.views.slice(6, 9)) { b.t.ctl.apply(v, {}); await b.t.tick(0.05) }
    await b.t.tick(4.6)
    await b.t.playAll()
    expect(steps(b.t, 'deal').map((x) => x.sig)).toEqual([true])
    expect(steps(b.t, 'peek').map((x) => x.sig)).toEqual([true])
    expect(b.t.ctl.myDecision).toBe(true)
  })

  it('the deal and the peek play in full even when I act first', async () => {
    const { t, views } = table('two_seats')
    await t.feed(views.slice(0, 2))
    t.ctl.apply(views[2]!, {}) // the deal
    await t.tick(0.5)
    t.ctl.apply(views[3]!, {}) // the bot stands half a second later: my turn, 1.5 s from now (mid-peek)
    await t.tick(4)
    await t.playAll()
    expect(steps(t, 'deal').map((x) => x.sig)).toEqual([true])
    expect(steps(t, 'peek').map((x) => x.sig)).toEqual([true])
    expect(t.ctl.myDecision).toBe(true)
    expect(tableOf(t.scene)).toEqual(expected(views[3]!, 1))
  })

  it('a row of bot actions shortens the stage hold and never snaps', async () => {
    const { t, views } = table('others_hit_double_bust_split')
    await t.feed(views.slice(0, 7))
    t.beats.length = 0
    // a card whose view already waits behind it flies straight to its column
    t.ctl.apply(views[7]!, {}) // seat 0 hits a 7...
    t.ctl.apply(views[8]!, {}) // ...and stands at once
    await t.tick(3)
    expect(steps(t, 'onStage')).toHaveLength(0)
    expect(steps(t, 'column').map((b) => b.cards)).toEqual([['7C']])
    await t.feed(views.slice(9, 11))
    // a hold on the stage ends when the next view arrives: seat 3 busts (0.8 s on the stage), seat 4 splits 0.3 s later
    t.beats.length = 0
    t.ctl.apply(views[11]!, {})
    await t.tick(0.5)
    expect(steps(t, 'onStage').map((b) => b.cards)).toEqual([['TH']])
    t.ctl.apply(views[12]!, {})
    await t.tick(0.6)
    expect(steps(t, 'column').map((b) => b.cards)).toEqual([['TH']])
    // and seats 4 and 5 acting every 0.7 s never build a backlog that snaps
    for (const v of views.slice(13, 16)) { t.ctl.apply(v, {}); await t.tick(0.7) }
    await t.tick(12)
    await t.playAll()
    expect(steps(t, 'snap')).toHaveLength(0)
    expect(tableOf(t.scene)).toEqual(expected(views[15]!, 2))
  })

  it('the round\'s end plays in full before the next bet, and a backlog still snaps', async () => {
    // two_seats: I am the last to act; my hit asks me again (the 1.5 s cap is armed), and my stand ends the round right behind it
    const { t, views } = table('two_seats')
    await t.feed(views.slice(0, 4))
    t.beats.length = 0
    const skip = vi.spyOn(t.stage, 'skip')
    t.ctl.apply(views[4]!, {})
    t.ctl.apply(views[5]!, {})
    await t.tick(14)
    await t.playAll()
    expect(skip).not.toHaveBeenCalled()
    for (const step of ['hole', 'result', 'mine', 'sweep']) expect(steps(t, step).length, step).toBeGreaterThan(0)
    expect(t.beats.filter((b) => ['hole', 'mine', 'sweep'].includes(b.step)).map((b) => b.sig)).toEqual([true, true, true])
    expect(tableOf(t.scene)).toEqual(expected(views[5]!, 1))

    // the round's end of curse_three_rounds with three bets queued behind it: the bets are snapped
    const b = table('curse_three_rounds')
    await b.t.feed(b.views.slice(0, 13))
    b.t.beats.length = 0
    for (const v of b.views.slice(13, 17)) b.t.ctl.apply(v, {})
    await b.t.playAll()
    expect(steps(b.t, 'snap')).toHaveLength(1)
  })

  it('stages a round that ended at the deal', async () => {
    for (const name of ['dealer_natural', 'all_resolved_at_deal'] as const) {
      const { t, views } = table(name)
      await t.feed(views.slice(0, -1))
      t.beats.length = 0
      const end = views.at(-1)!
      const last = end.last_round!
      await t.feed([end])
      // the deal from last_round: each seat's two cards and the crupiê's upcard, its hole card face down
      expect(steps(t, 'deal')).toHaveLength(1)
      expect(steps(t, 'deal')[0]!.cards).toEqual([
        ...last.seats.map((s) => s.hands[0]!.cards[0]!), last.dealer.cards[0],
        ...last.seats.map((s) => s.hands[0]!.cards[1]!), '?',
      ])
      expect(steps(t, 'peek')[0]!.text).toBe(last.dealer.natural ? 'natural' : 'none')
      expect(steps(t, 'hole')[0]!.text).toBe(last.dealer.natural ? 'fast' : 'slow')
      expect(steps(t, 'result')).toHaveLength(5)
      expect(steps(t, 'sweep')).toHaveLength(1)
      expect(tableOf(t.scene), name).toEqual(expected(end, 2))
    }
  })

  it('a tap while the decision is not mine finishes the staging at once', async () => {
    const { t, views } = table('others_hit_double_bust_split')
    await t.feed(views.slice(0, 7))
    t.ctl.apply(views[7]!, {}) // seat 0 hits: its card goes to the stage
    await flush()
    expect(t.ctl.busy).toBe(true)
    t.ctl.skip()
    await idle(t)
    expect(t.ctl.busy).toBe(false)
    expect(tableOf(t.scene)).toEqual(expected(views[7]!, 2))
  })

  it('the deal takes the tray away and my bet stands in my circle', async () => {
    const { t, views } = table('hit_stand_win')
    await t.feed(views.slice(0, 6))
    expect(t.scene.table!.tray.length).toBeGreaterThan(0)
    t.ctl.apply(views[6]!, {}) // my bet of 50 goes in: the deal
    await t.tick(0.2)
    expect(t.scene.table!.tray).toEqual([])
    expect(t.scene.world.piles.bet[0]!.shown).toBe(50)
  })

  it('once the deal lands each plate says its seat\'s total, and the crupiê\'s its upcard', async () => {
    const { t, views } = table('hit_stand_win')
    await t.feed(views.slice(0, 6))
    t.ctl.apply(views[6]!, {})
    for (let i = 0; i < 80 && !steps(t, 'deal').length; i++) await t.tick(0.05)
    const w = t.scene.world, c = t.scene.layout!
    expect(w.signs[c.placeOf(0)]!.sub).toBe('18 · 1.000') // JS 8H
    expect(w.signs[c.placeOf(5)]!.sub).toBe('19 · 1.000') // JH 9S
    expect(w.signs[7]!.sub).toBe('10')
  })

  it('peeks only when the view says so, and turns the hole card fast on the dealer\'s natural', async () => {
    const a = table('others_hit_double_bust_split') // the crupiê shows a 9: no peek
    await a.t.feed(a.views)
    expect(steps(a.t, 'peek')).toHaveLength(0)
    expect(steps(a.t, 'hole')[0]!.text).toBe('slow')
    const b = table('peek_no_natural')
    await b.t.feed(b.views)
    expect(steps(b.t, 'peek').map((x) => x.text)).toEqual(['none'])
    expect(steps(b.t, 'hole')[0]!.text).toBe('slow')
    const c = table('dealer_natural')
    await c.t.feed(c.views)
    expect(steps(c.t, 'peek').map((x) => x.text)).toEqual(['natural'])
    expect(steps(c.t, 'hole')[0]!.text).toBe('fast')
  })
})

describe('the hole card and the felt', () => {
  /** A card's lowest and highest points as the renderer draws them: the shader's curl along its width
   * (`shaders.ts`: y += bend · (x / 0.31)² · 0.07, before the size), its size grown over the felt. */
  const extent = (c: CardObj): [number, number] => {
    const it = cardItem(c), s = it.s!, bend = it.a![2]
    let lo = Infinity, hi = -Infinity
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 10; j++) for (const side of [1, -1]) {
      const x = (i / 8 - 0.5) * CARD_W, z = (0.5 - j / 10) * CARD_L, hx = x / 0.31
      const y = it.p[1] + Q.rot(it.q!, [x * s, (side * 0.0035 + bend * hx * hx * 0.07) * s, z * s])[1]
      lo = Math.min(lo, y); hi = Math.max(hi, y)
    }
    return [lo, hi]
  }
  /** The hole card's extremes over every frame from view `from` on, until `beat` and `text` have played. */
  const watch = async (t: Table, views: BlackjackView[], from: number, beat: string, text: string) => {
    let lo = Infinity, hi = -Infinity
    for (let i = from, f = 0; f < 60 * 30; f++) {
      if (i < views.length && !t.ctl.busy) t.ctl.apply(views[i++]!, {})
      await t.tick(1 / 60)
      const c = t.scene.world.cards.get(dealerKey(1))
      if (c?.vis) { const [a, b] = extent(c); lo = Math.min(lo, a); hi = Math.max(hi, b) }
      if (steps(t, beat).some((b) => b.text === text)) break
    }
    expect(steps(t, beat).map((b) => b.text)).toContain(text)
    return { lo, hi }
  }
  // a lying card's underside touches the felt within its own thickness (0.0035 × its size)
  const FELT = -0.006

  for (const size of REFERENCE_SIZES) {
    it(`the peek lifts the hole card's edge on the crupiê's side and sinks no part of it into the felt (${size.join(' × ')})`, async () => {
      const { t, views } = table('peek_no_natural', { size })
      const at = views.findIndex((v) => v.dealer.peeked)
      await t.feed(views.slice(0, at))
      const { lo, hi } = await watch(t, views, at, 'peek', 'none')
      expect(lo).toBeGreaterThanOrEqual(FELT)
      expect(hi).toBeGreaterThan(0.25) // the house does look under it
    })
  }

  // every card seen through whole rounds: the deal, the turns, a surrender (mine and a bot's), a split,
  // the five-card fan, the joker, the Seguro, the new chaos cards, the settlement and the sweep
  for (const name of ['hit_stand_win', 'split_both_win', 'flag_mine_last', 'flag_bot', 'free_split_4', 'five_win', 'joker_hit', 'insurance_bust', 'deal_round_2'] as const) {
    it(`no card sinks into the felt through ${name}, the sweep and the surrender included`, async () => {
      const { t, views } = table(name)
      let lo = Infinity, worst = '', i = 0, idle = 0
      for (let f = 0; f < 60 * 120 && idle < 30; f++) {
        if (i < views.length && !t.ctl.busy) t.ctl.apply(views[i++]!, {})
        await t.tick(1 / 60)
        for (const c of t.scene.world.cards.values()) {
          if (!c.vis || c.alpha < 0.05) continue
          const [a] = extent(c)
          if (a < lo) { lo = a; worst = `${c.key} after ${t.beats.at(-1)?.step ?? 'nothing'}` }
        }
        idle = i >= views.length && !t.ctl.busy ? idle + 1 : 0
      }
      expect(i).toBe(views.length)
      expect(lo, worst).toBeGreaterThanOrEqual(FELT)
    })
  }

  it('the hole card turns on the crupiê\'s natural and on its turn without sinking into the felt', async () => {
    const a = table('dealer_natural')
    expect((await watch(a.t, a.views, 0, 'hole', 'fast')).lo).toBeGreaterThanOrEqual(FELT)
    const b = table('peek_no_natural')
    expect((await watch(b.t, b.views, 0, 'hole', 'slow')).lo).toBeGreaterThanOrEqual(FELT)
  })
})

describe('the others\' turns on the middle stage', () => {
  it('each card a bot takes shows on the middle stage, then goes to its column', async () => {
    const { t, views } = table('others_hit_double_bust_split')
    await t.feed(views.slice(0, 7))
    t.beats.length = 0
    await t.feed([views[7]!]) // seat 0 hits a 7
    const c = t.scene.layout!
    const shown = steps(t, 'onStage')
    expect(shown.map((b) => b.cards)).toEqual([['7C']])
    // on the stage: in the middle under the arcs
    expect(Math.abs(shown[0]!.at![0])).toBeLessThan(0.2)
    expect(shown[0]!.at![2]).toBeLessThan(c.stageTop)
    expect(shown[0]!.at![2]).toBeGreaterThan(c.stageTop - 2)
    expect(steps(t, 'column').map((b) => b.cards)).toEqual([['7C']])
    const card = t.scene.world.cards.get(handKey(0, 0, 2))!
    expect(Math.abs(card.p[0])).toBeGreaterThan(2)
    expect(steps(t, 'say').map((b) => b.text)).toContain('s0:hit 19')
  })

  it('a bot that stands shows nothing on the stage', async () => {
    const { t, views } = table('others_hit_double_bust_split')
    await t.feed(views.slice(0, 8))
    t.beats.length = 0
    await t.feed([views[8]!]) // seat 0 stands on 19
    expect(steps(t, 'onStage')).toHaveLength(0)
    expect(steps(t, 'say').map((b) => b.text)).toEqual(['s0:stand 19'])
  })

  it('a bot that splits plays both hands side by side on the stage', async () => {
    const { t, views } = table('others_hit_double_bust_split')
    await t.feed(views.slice(0, 12))
    t.beats.length = 0
    await t.feed([views[12]!]) // seat 4 splits its eights
    const w = t.scene.world, c = t.scene.layout!
    const hands = [0, 1].map((h) => [0, 1].map((k) => w.cards.get(handKey(4, h, k))!))
    // side by side in the middle, under the arcs, the first hand on the left
    for (const hd of hands) for (const card of hd) { expect(Math.abs(card.p[0])).toBeLessThan(1.6); expect(card.p[2]).toBeLessThan(c.stageTop) }
    expect(hands[0]![0]!.p[0]).toBeLessThan(hands[1]![0]!.p[0])
    expect(steps(t, 'say').map((b) => b.text)).toContain('s4:split 16')
    await t.feed(views.slice(13, 15)) // both hands stand; the turn moves on: back to its column
    for (const hd of hands) for (const card of hd) expect(Math.abs(card.p[0])).toBeGreaterThan(2)
    expect(tableOf(t.scene).seats[4]!.plate).toBe('hands 18 17')
  })

  it('my split\'s two plates say each hand\'s total, the one being played lit', async () => {
    const { t, views } = table('split_both_win')
    await t.feed(views.slice(0, 10)) // I split my eights: 8 10 and 8 10
    const w = t.scene.world
    expect([w.signs[8], w.signs[9]].map((sg) => [sg?.name, sg?.sub, sg?.on])).toEqual([['Mão 1', '18', 0.7], ['Mão 2', '18', 0]])
    await t.feed([views[10]!]) // the first stands: the second is played
    expect([w.signs[8], w.signs[9]].map((sg) => [sg?.sub, sg?.on])).toEqual([['18', 0], ['18', 0.7]])
  })

  it('the double\'s card lies sideways', async () => {
    const { t, views } = table('double_win')
    await t.feed(views.slice(0, 9))
    t.beats.length = 0
    await t.feed([views[9]!]) // I double an 11 and draw a 9
    const card = t.scene.world.cards.get(handKey(2, 0, 2))!
    expect(Math.abs(Math.abs(yawOf(card.q)) - Math.PI / 2)).toBeLessThan(0.01)
    expect(steps(t, 'double').map((b) => b.cards)).toEqual([['9S']])
    // a bot's double shows sideways on the stage too
    const o = table('others_hit_double_bust_split')
    await o.t.feed(o.views.slice(0, 9))
    o.t.beats.length = 0
    await o.t.feed([o.views[9]!])
    expect(steps(o.t, 'onStage').map((b) => b.text)).toEqual(['s1 sideways'])
  })

  it('the Seguro sends the last card back to the shoe', async () => {
    const { t, views } = table('insurance_bust')
    await t.feed(views.slice(0, 10))
    t.beats.length = 0
    await t.feed([views[10]!]) // I play it on the bust: the king goes back
    expect(steps(t, 'insurance').map((b) => [b.text, b.cards])).toEqual([['s2', ['KS']]])
    expect(t.scene.world.cards.get(handKey(2, 0, 2))).toBeUndefined()
    expect(t.cartouches.some((c) => c.message === 'insured')).toBe(true)
  })
})

describe('chaos as objects', () => {
  it('the cursed card scorches when dealt to a seat, the shoe smokes while the curse lasts, and a cursed card dealt to the crupiê shows nothing', async () => {
    const { t, views } = table('cursed_split')
    await t.feed(views.slice(0, 6))
    // the shoe smokes, in mint
    t.scene.world.parts.length = 0
    t.scene.step(0.5)
    expect(t.scene.world.parts.some((p) => p.kind === 5 && (p.mintK ?? 0) > 0)).toBe(true)
    t.beats.length = 0
    await t.feed([views[6]!]) // I am dealt the cursed 8
    expect(steps(t, 'curse').map((b) => [b.text, b.cards])).toEqual([['s2', ['8S']]])
    expect(t.scene.world.cards.get(handKey(2, 0, 0))!.burn).toBe(-1)
    expect(t.cartouches.some((c) => c.message === 'marked me')).toBe(true)
    // the curse over: no smoke
    const off = table('curse_three_rounds')
    await off.t.feed(off.views.slice(0, 40))
    off.t.scene.world.parts.length = 0
    off.t.scene.step(0.5)
    expect(off.t.scene.world.parts.some((p) => p.kind === 5)).toBe(false)
    const d = table('cursed_to_dealer')
    await d.t.feed(d.views)
    expect(steps(d.t, 'curse')).toHaveLength(0)
  })

  it('a split keeps the scorch on the hand that kept the cursed card', async () => {
    const { t, views } = table('cursed_split')
    await t.feed(views.slice(0, 9))
    t.beats.length = 0
    await t.feed([views[9]!]) // I split my eights; the first is cursed
    expect(steps(t, 'split').map((b) => b.cards)).toEqual([[handKey(2, 0, 0)]])
    expect(t.scene.world.cards.get(handKey(2, 0, 0))!.burn).toBe(-1)
    expect(t.scene.world.cards.get(handKey(2, 1, 0))!.burn).toBe(0)
  })

  it('the Limite móvel turns the dial a number at a time and reprints both lines, and both go back with the round', async () => {
    const { t, views } = table('limit_19_table')
    await t.feed(views.slice(0, 8))
    t.beats.length = 0
    const prints = t.scene.renderer.prints.length
    await t.feed([views[8]!]) // I play it: 19
    expect(steps(t, 'dial').map((b) => b.text)).toEqual(['20', '19'])
    expect(steps(t, 'reprint').map((b) => b.text)).toEqual(['first+second'])
    expect(t.scene.renderer.prints.slice(prints)[0]!.burn).toBe(true)
    expect(tableOf(t.scene).print).toEqual(printLines(19, 15, null, WORDS.print))
    t.beats.length = 0
    await t.feed(views.slice(9)) // the round ends
    expect(steps(t, 'dial').map((b) => b.text)).toEqual(['20', '21'])
    expect(tableOf(t.scene).dial).toBeNull()
    expect(tableOf(t.scene).print).toEqual(printLines(21, 17, null, WORDS.print))
  })

  it('the drunk dealer\'s cards lie askew and the glass stands by the shoe', async () => {
    const { t, views } = table('drunk_18')
    await t.feed(views.slice(0, 9))
    t.beats.length = 0
    await t.feed([views[9]!]) // I play it
    expect(steps(t, 'glass')).toHaveLength(1)
    expect(steps(t, 'reprint').map((b) => b.text)).toEqual(['second'])
    expect(t.scene.table!.glass).toBe(1)
    const c = t.scene.layout!, up = t.scene.world.cards.get(dealerKey(0))!
    const straight = dealerPose(c, 0, 2, true, false, false)
    expect(Math.hypot(up.p[0] - straight.p[0], up.p[2] - straight.p[2]) + Math.abs(yawOf(up.q) - yawOf(straight.q))).toBeGreaterThan(0.01)
  })

  it('my fifth card under the five-card rule opens my hand into a fan, shines it and stamps "5 cartas"', async () => {
    const { t, views } = table('five_win')
    const fifth = views.findIndex((v) => v.seats[2]!.hands[0]?.five_card)
    await t.feed(views.slice(0, fifth))
    expect(steps(t, 'five')).toEqual([])
    t.beats.length = 0
    await t.feed([views[fifth]!])
    expect(steps(t, 'five').map((b) => b.text)).toEqual(['5 cartas'])
    const cards = [0, 1, 2, 3, 4].map((k) => t.scene.world.cards.get(handKey(2, 0, k))!)
    const yaws = cards.map((c) => yawOf(c.q))
    // turned out from the middle card, 0.16 rad a card, the middle one straight
    expect(yaws[2]).toBeCloseTo(0, 6)
    for (let k = 1; k < 5; k++) expect(Math.abs(yaws[k]! - yaws[k - 1]!)).toBeCloseTo(0.16, 6)
    expect(Math.sign(yaws[0]!)).toBe(-Math.sign(yaws[4]!))
    // the middle card highest on the arc
    expect(cards[2]!.p[2]).toBeGreaterThan(cards[0]!.p[2])
    expect(cards[2]!.p[2]).toBeGreaterThan(cards[4]!.p[2])
    // a faint mint stays on the hand while it stands
    expect(cards.every((c) => c.mint > 0.1 && c.mint < 0.2)).toBe(true)
  })

  it('a five-card hand that ends the round still fans and stamps, then settles', async () => {
    const { t, sc, views } = table('five_ends_round')
    await t.feed(views.slice(0, -1))
    t.beats.length = 0
    await t.feed(views.slice(-1))
    const order = t.beats.map((b) => b.step)
    expect(steps(t, 'five').map((b) => b.text)).toEqual(['5 cartas'])
    expect(order.indexOf('five')).toBeLessThan(order.indexOf('hole'))
    expect(order.indexOf('five')).toBeLessThan(order.indexOf('mine'))
    expect(tableOf(t.scene)).toEqual(expected(views.at(-1)!, sc.seat))
  })

  it('reduced motion lands the coupe and the fan at once', async () => {
    // no time passes: each view is applied and the table is idle
    const at = async (t: Table, vs: (typeof SCENARIOS)[ScenarioName]['views']) => { for (const v of vs) { t.ctl.apply(v, {}); await idle(t) } }
    const gala = table('gala_win', { reduced: true })
    await at(gala.t, gala.views.slice(0, 10))
    expect(gala.t.scene.table!.objects.coupe).toBe(1)
    const five = table('five_win', { reduced: true })
    const fifth = five.views.findIndex((v) => v.seats[2]!.hands[0]?.five_card)
    await at(five.t, five.views.slice(0, fifth + 1))
    expect(steps(five.t, 'five')).toHaveLength(1)
    expect(Math.abs(yawOf(five.t.scene.world.cards.get(handKey(2, 0, 0))!.q))).toBeCloseTo(0.32, 6)
  })

  it('reduced motion: my surrender lifts and waves no flag, and still ends equal to the view', async () => {
    const { t, sc, views } = table('flag_mine_last', { reduced: true })
    for (const v of views) { t.ctl.apply(v, {}); await idle(t) }
    expect(steps(t, 'surrender')).toHaveLength(1)
    const O = t.scene.table!.objects
    expect([O.flag, O.flagUp, O.flagWave, O.flagLift]).toEqual([0, 0, 0, 0])
    expect(tableOf(t.scene)).toEqual(expected(views.at(-1)!, sc.seat))
  })

  it('my five-card rule lights a dot for each card my hand already holds, and one more as each lands', async () => {
    const { t, views } = table('five_win')
    await t.feed(views.slice(0, 9))
    expect(t.scene.model!.marks.fiveLit).toBe(0)
    await t.feed([views[9]!])
    expect(t.scene.model!.marks.fiveLit).toBe(2)
    const prints = t.scene.renderer.prints.length
    await t.feed([views[10]!])
    // one repaint for the card (the reconcile then finds nothing new to paint)
    expect(t.scene.renderer.prints.slice(prints).map((p) => p.burn)).toEqual([false])
    expect(t.scene.model!.marks.fiveLit).toBe(3)
  })

  it('my surrender: the flag comes in and waves, my cards go to the crupiê, half my bet comes back, and the round settles after it', async () => {
    const { t, sc, views } = table('flag_mine_last')
    await t.feed(views.slice(0, -1))
    t.beats.length = 0
    t.ladderLog.length = 0
    t.balances.length = 0
    t.gains.length = 0
    const end = views.at(-1)!
    let lift = 0, wave = 0
    t.ctl.apply(end, {})
    for (let i = 0; i < 400 && t.ctl.busy; i++) {
      await t.tick(0.05)
      const O = t.scene.table!.objects
      lift = Math.max(lift, O.flagLift); wave = Math.max(wave, O.flagWave)
    }
    await t.playAll()
    expect([lift > 0.5, wave > 1]).toEqual([true, true])
    const order = t.beats.map((b) => b.step)
    expect(steps(t, 'surrender').map((b) => b.text)).toEqual(['s5'])
    expect(order.indexOf('surrender')).toBeLessThan(order.indexOf('hole'))
    expect(t.cartouches.some((c) => c.message === 'msg rendeu 25')).toBe(true)
    // no rung for a hand given up, and my balance runs once: up by the refund, to the view's chips
    expect(t.ladderLog.filter((b) => b.step === 'rung')).toEqual([])
    expect(t.balances).toEqual([[950, 975]])
    expect(end.seats[5]!.chips).toBe(975)
    expect(t.gains).toEqual([-25])
    // the flag goes with the hand
    expect([t.scene.table!.objects.flag, t.scene.table!.objects.flagLift]).toEqual([0, 0])
    expect(tableOf(t.scene)).toEqual(expected(end, sc.seat))
  })

  it("a bot's surrender: Rende on its tag, its cards on the middle stage, then to the crupiê, and what came back on its tag", async () => {
    const { t, sc, views } = table('flag_bot')
    const i = views.findIndex((v) => v.seats[0]!.hands[0]?.surrendered)
    await t.feed(views.slice(0, i))
    t.beats.length = 0
    await t.feed([views[i]!])
    expect(steps(t, 'surrender').map((b) => b.text)).toEqual(['s0'])
    expect(steps(t, 'say').map((b) => b.text)).toEqual(['s0:plays blackjack.white_flag', 's0:rende', 's0:rendeu 25'])
    expect(steps(t, 'onStage').map((b) => b.text)).toEqual(['s0 surrender'])
    const order = t.beats.map((b) => b.step)
    expect(order.indexOf('onStage')).toBeLessThan(order.indexOf('surrender'))
    expect(tableOf(t.scene).seats[0]!.hands).toEqual([])
    expect(tableOf(t.scene)).toEqual(expected(views[i]!, sc.seat))
  })

  it("a bot's two cards lie side by side on the stage, and turn down there before they slide off", async () => {
    const { t, views } = table('flag_bot')
    const i = views.findIndex((v) => v.seats[0]!.hands[0]?.surrendered)
    await t.feed(views.slice(0, i))
    const w = t.scene.world, c = t.scene.layout!
    const [a, b] = [0, 1].map((k) => w.cards.get(handKey(0, 0, k))!)
    t.ctl.apply(views[i]!, {})
    // its Bandeira branca is shown first; then it gives the hand up
    for (let n = 0; n < 200 && !steps(t, 'say').some((b) => b.text === 's0:rende'); n++) await t.tick(0.02)
    // on the stage: apart, face up, at the stage's line
    await t.tick(0.55)
    const sp = stagePose(c)
    expect(Math.abs(a!.p[0] - b!.p[0])).toBeGreaterThan(CARD_W * a!.s)
    for (const o of [a!, b!]) { expect(o.p[2]).toBeCloseTo(sp.p[2], 2); expect(faceDown(o.q)).toBe(false) }
    // they stay face up 0.45 s after the second lands, then turn down there, not back at the seat
    await t.tick(0.3)
    for (const o of [a!, b!]) expect(faceDown(o.q)).toBe(false)
    await t.tick(0.4)
    for (const o of [a!, b!]) { expect(faceDown(o.q)).toBe(true); expect(o.p[2]).toBeCloseTo(sp.p[2], 2); expect(Math.abs(o.p[0])).toBeLessThan(1) }
    await t.playAll()
  })

  it("a dot of the five-card rule lit by a card repaints my circle without burning", async () => {
    const { t, views } = table('five_win')
    const five = (v: (typeof views)[number]) => v.plays.some((e) => e.id === 'blackjack.five_card_rule')
    const dealt = views.findIndex((v) => five(v) && (v.seats[2]!.hands[0]?.cards.length ?? 0) === 2)
    const fifth = views.findIndex((v) => five(v) && v.seats[2]!.hands[0]?.cards.length === 5)
    await t.feed(views.slice(0, dealt + 1))
    expect(t.scene.model!.marks.fiveLit).toBe(2)
    const prints = t.scene.renderer.prints.length
    await t.feed(views.slice(dealt + 1, fifth + 1))
    expect(t.scene.model!.marks.fiveLit).toBe(5)
    const after = t.scene.renderer.prints.slice(prints)
    expect(after.length).toBeGreaterThan(0)
    expect(after.every((p) => !p.burn)).toBe(true)
  })

  it('the Draft\'s card stands in the crupiê\'s box', async () => {
    const { t, views } = table('draft_revealed')
    await t.feed(views.slice(0, 12))
    t.beats.length = 0
    await t.feed([views[12]!])
    // whichever card the Draft drew (from the rooms' ten 21 cards)
    const drawn = views[12]!.draft.stake!
    expect(steps(t, 'stake').map((b) => b.cards)).toEqual([[drawn]])
    const card = t.scene.world.cards.get(STAKE_KEY)!, pose = stakePose(t.scene.layout!)
    expect(card.p[0]).toBeCloseTo(pose.p[0], 5)
    expect(card.p[2]).toBeCloseTo(pose.p[2], 5)
    expect(faceDown(card.q)).toBe(false)
    expect(t.cartouches.some((c) => c.message === `draft ${drawn}`)).toBe(true)
  })
})

describe('the table\'s whole run', () => {
  it('no light on the felt marks whose turn it is', async () => {
    const { t, views } = table('hit_stand_win')
    t.scene.renderer.keepFrames = true
    for (const v of views.slice(0, 12)) {
      t.ctl.apply(v, {})
      await t.tick(0.3)
      await t.playAll()
      t.scene.render()
    }
    const warm = t.scene.renderer.frames.flatMap((f) => f.marks ?? []).filter((m) => Math.floor(m[3] ?? 0) === 1)
    expect(warm).toEqual([])
  })

  it('nothing touches anything at the end of each step of every scenario', async () => {
    for (const size of REFERENCE_SIZES) {
      for (const name of names) {
        const { t, views } = table(name, { size })
        await t.feed(views, (i) => {
          expect(touching(footprints(t.scene)), `${name} ${size.join('x')} view ${i}`).toEqual([])
        })
        t.ctl.dispose()
      }
    }
    // Every scenario at every reference size: about 3 s alone, but over 15 s while the whole
    // suite runs in parallel, so it gets its own budget.
  }, 60_000)

  it('reduced motion: no shake, zoom or flying chips, the print swaps, and the table still ends equal to the view', async () => {
    for (const name of ['others_hit_double_bust_split', 'limit_19_table', 'insurance_bust', 'flag_bot', 'flag_mine_last'] as const) {
      const { t, sc, views } = table(name, { reduced: true })
      for (const v of views) {
        t.ctl.apply(v, {})
        await idle(t)
        const w = t.scene.world
        expect(w.fx.trauma).toBe(0)
        expect(w.fx.zoom).toBe(0)
        expect(w.flyers).toEqual([])
        expect(tableOf(t.scene), name).toEqual(expected(v, sc.seat))
      }
      expect(t.scene.renderer.prints.every((p) => !p.burn)).toBe(true)
    }
  })

  it('while paused every timeline stands still', async () => {
    const { t, views } = table('others_hit_double_bust_split')
    await t.feed(views.slice(0, 7))
    t.ctl.setPaused(1)
    t.ctl.apply(views[7]!, {})
    await t.tick(2)
    expect(t.ctl.view).toBe(views[6]) // nothing staged while paused
    expect(steps(t, 'hit')).toHaveLength(0)
    t.ctl.setPaused(null)
    await t.tick(0.2)
    t.ctl.setPaused(2) // paused mid-staging: the card stands where it is
    const card = t.scene.world.cards.get(handKey(0, 0, 2))
    const at = card ? [...card.p] : null
    await t.tick(2)
    expect(card ? [...card.p] : null).toEqual(at)
    expect(t.ctl.busy).toBe(true)
    t.ctl.setPaused(null)
    await t.tick(4)
    await t.playAll()
    expect(tableOf(t.scene)).toEqual(expected(views[7]!, 2))
  })
})

describe('my discard and the pause', () => {
  it('my discard scorches the card where it stands, and the others close up without it', async () => {
    const { t, views } = table('draft_won_fourth_card', { reduced: true })
    await t.feed(views.slice(0, 26)) // the match ends: my hand holds four
    expect(t.scene.model!.myChaos).toHaveLength(4)
    await t.feed([views[26]!]) // I discarded the first
    expect(steps(t, 'discarded').map((b) => [b.text, b.cards])).toEqual([['0', ['blackjack.moving_target']]])
    expect([...t.scene.world.cards.keys()].filter((k) => k.startsWith('burn:'))).toEqual([])
    expect(t.scene.model!.myChaos).toEqual(views[26]!.you!.chaos_hand)
    expect(t.cartouches.some((c) => c.message === 'discarded blackjack.moving_target')).toBe(true)
  })

  it('a paused table still places its first view, and stages nothing more until the pause ends', async () => {
    const { t, views } = table('hit_stand_win')
    t.ctl.setPaused(Date.now())
    t.ctl.apply(views[0]!, {})
    await flush()
    expect(t.scene.table).not.toBeNull()
    expect(t.ctl.view).toBe(views[0])
    t.ctl.apply(views[1]!, {})
    await flush()
    expect(t.ctl.view).toBe(views[0])
    t.ctl.setPaused(null)
    await t.playAll()
    expect(t.ctl.view).toBe(views[1])
  })
})

describe('Divisão livre: the blade, the small circles, up to four hands of mine', () => {
  /** The pile of my hand h under the Divisão livre: my circle, then the small circles in order. */
  const pileOf = (t: Table, h: number) => (h === 0 ? 0 : t.scene.world.N + h)
  const shown = (t: Table) => t.scene.world.piles.bet.map((p) => p.shown)
  /** Plays a view on, a twentieth of a second at a time, calling `each` after every step. */
  const watch = async (t: Table, view: (typeof SCENARIOS)[ScenarioName]['views'][number], each: () => void) => {
    t.ctl.apply(view, {})
    for (let i = 0; i < 400 && t.ctl.busy; i++) { await t.tick(0.05); each() }
    await t.playAll()
  }

  it('the blade comes in by my circle, parts my two different cards with a mint spark, the small circle burns in and my second stack goes into it', async () => {
    const { t, sc, views } = table('free_split_4')
    await t.feed(views.slice(0, 9))
    t.beats.length = 0
    const prints = t.scene.renderer.prints.length
    const O = t.scene.table!.objects, mid = t.scene.layout!.my.cards
    let closest = Infinity
    await watch(t, views[9]!, () => { if (O.bladeAt) closest = Math.min(closest, Math.abs(O.bladeAt.p[0] - mid[0])) })
    // it went to my cards, between the two
    expect(closest).toBeLessThan(0.5)
    expect(steps(t, 'blade').map((b) => b.text)).toEqual(['in', 'spark'])
    expect([O.blade, O.bladeAt]).toEqual([1, null])
    // the new small circle burns into the felt
    expect(t.scene.renderer.prints.slice(prints).some((p) => p.burn)).toBe(true)
    expect(shown(t)[pileOf(t, 1)]).toBe(50)
    expect(shown(t)[t.scene.world.N]).toBe(0)
    expect(tableOf(t.scene)).toEqual(expected(views[9]!, sc.seat))
    // the blade goes with the round
    await t.feed(views.slice(10))
    expect(O.blade).toBe(0)
  })

  it('four hands of mine: the one in play large in my band, the others small on a row above with their plates, each stack in its own circle', async () => {
    const { t, sc, views } = table('free_split_4')
    await t.feed(views.slice(0, 13))
    const c = t.scene.layout!, w = t.scene.world
    const at = (h: number, k = 0) => w.cards.get(handKey(2, h, k))!
    // hand 2 of 4 is mine to play
    expect(at(1).p[2]).toBeCloseTo(c.my.cards[1], 3)
    expect(at(1).s).toBeCloseTo(c.S.me, 6)
    for (const h of [0, 2, 3]) { expect(at(h).p[2]).toBeCloseTo(c.row.z, 3); expect(at(h).s).toBeCloseTo(c.row.sc, 6) }
    expect(at(0).p[0]).toBeLessThan(at(2).p[0])
    expect(at(2).p[0]).toBeLessThan(at(3).p[0])
    expect(tableOf(t.scene).myPlates).toEqual(['Mão 1 · 15', null, 'Mão 3 · 9', 'Mão 4 · 14'])
    expect(myLines(t.scene.model!, 10, WORDS)).toEqual(['Mão 2 de 4 · 14'])
    expect([0, 1, 2, 3].map((h) => shown(t)[pileOf(t, h)])).toEqual([50, 50, 50, 50])
    // the next hand comes down large, the finished one goes up small: they slide, not jump
    let between = false
    await watch(t, views[13]!, () => { const z = at(2).p[2]; if (z < c.row.z - 0.1 && z > c.my.cards[1] + 0.1) between = true })
    expect(between).toBe(true)
    expect(at(2).p[2]).toBeCloseTo(c.my.cards[1], 3)
    expect(at(1).p[2]).toBeCloseTo(c.row.z, 3)
    expect(tableOf(t.scene)).toEqual(expected(views[13]!, sc.seat))
  })

  it('a split of a middle hand keeps each hand’s chips in its own circle', async () => {
    const { t, sc } = table('free_split_middle')
    // the last hand of mine (8H TS) doubles its bet, so its stack reads apart from the others
    const views = SCENARIOS.free_split_middle.views.map((v) => structuredClone(v))
    for (const v of views) for (const hd of v.seats[2]!.hands) if (hd.cards[0] === '8H') hd.bet = 100
    await t.feed(views.slice(0, 12))
    // before: my circle, then 50 and 100 in the first two small circles
    expect([0, 1, 2].map((h) => shown(t)[pileOf(t, h)])).toEqual([50, 50, 100])
    const peak = shown(t).map(() => 0)
    t.ctl.apply(views[12]!, {})
    for (let i = 0; i < 160 && t.ctl.busy; i++) {
      await t.tick(0.05)
      shown(t).forEach((v, p) => { peak[p] = Math.max(peak[p]!, v) })
    }
    await t.playAll()
    // the 100 slid one circle over and the new hand's 50 came into the circle it left: no circle ever held two hands' chips
    expect([0, 1, 2, 3].map((h) => shown(t)[pileOf(t, h)])).toEqual([50, 50, 50, 100])
    expect(peak[pileOf(t, 2)]).toBeLessThanOrEqual(100)
    expect(peak[pileOf(t, 3)]).toBeLessThanOrEqual(100)
    expect(tableOf(t.scene)).toEqual(expected(views[12]!, sc.seat))
  })

  it('my small circles burn away when the round is swept', async () => {
    const { t, views } = table('free_split_4')
    await t.feed(views.slice(0, -1))
    const prints = t.scene.renderer.prints.length
    await t.feed([views.at(-1)!])
    expect(t.scene.renderer.prints.slice(prints).some((p) => p.burn)).toBe(true)
    expect(t.scene.table!.model.marks.extraHands).toBe(0)
  })

  it('my four hands settle one by one, each large in my band while its rung plays', async () => {
    const { t, sc, views } = table('free_split_4')
    await t.feed(views.slice(0, -1))
    t.ladderLog.length = 0
    await t.feed([views.at(-1)!])
    expect(t.ladderLog.filter((b) => b.step === 'focus').map((b) => b.text)).toEqual(['0', '1', '2', '3'])
    expect(tableOf(t.scene)).toEqual(expected(views.at(-1)!, sc.seat))
  })

  it('reduced motion: the split and four hands land at once and end equal to the view', async () => {
    for (const name of ['free_split_4', 'free_split_middle'] as const) {
      const { t, sc, views } = table(name, { reduced: true })
      for (const v of views) {
        t.ctl.apply(v, {})
        await idle(t)
        expect(t.scene.world.flyers, name).toEqual([])
        expect(tableOf(t.scene), name).toEqual(expected(v, sc.seat))
      }
    }
  })
})

describe('Carta virada and the Curinga', () => {
  const hole = (t: Table) => t.scene.world.cards.get(dealerKey(1))!
  const watch = async (t: Table, view: (typeof SCENARIOS)[ScenarioName]['views'][number], each: () => void) => {
    t.ctl.apply(view, {})
    for (let i = 0; i < 600 && t.ctl.busy; i++) { await t.tick(0.03); each() }
    await t.playAll()
  }
  const jokerValue = jokerValueOf

  it("my Carta virada: the hole card lies face down as frosted glass with its face behind it; on the crupiê's turn the glass clears, then it turns", async () => {
    const { t, views } = table('faceup_mine')
    await t.feed(views.slice(0, 9))
    expect([faceDown(hole(t).q), hole(t).burn, hole(t).mint]).toEqual([true, 0, 0])
    await t.feed([views[9]!])
    const o = hole(t), code = views[9]!.dealer.cards[1]!
    expect([faceDown(o.q), o.cell, o.burn, o.mint]).toEqual([true, faceCell(code), 1, 0.8])
    await t.feed(views.slice(10, 13))
    let clearFirst: boolean | null = null
    await watch(t, views[13]!, () => { const c = t.scene.world.cards.get(dealerKey(1)); if (clearFirst === null && c?.vis && !faceDown(c.q)) clearFirst = c.burn === 0 })
    expect(clearFirst).toBe(true)
  })

  it("another seat's Carta virada: an ordinary back for me, and no mirror of mine", async () => {
    const { t, views } = table('faceup_bot')
    await t.feed(views.slice(0, views.findIndex((v) => v.plays.length) + 1))
    const o = hole(t)
    expect([faceDown(o.q), o.cell === o.back, o.burn, o.mint]).toEqual([true, true, 0, 0])
    expect(t.scene.table!.objects.mirror).toBe(0)
  })

  it("the frosted hole card keeps its face out of other seats' frames", () => {
    const v = SCENARIOS.faceup_mine.views[9]!, face = faceCell(v.dealer.cards[1]!)
    const frame = (seat: number, view: typeof v) => {
      const scene = makeScene()
      scene.snap(view, seat, NAMES)
      return buildDraws(scene.world, scene.table!, scene.layout!.scale).filter((d) => d.mesh === 'card').flatMap((d) => d.items)
    }
    // mine: face down, its face's cell behind the frost
    expect(frame(2, v).some((it) => it.a?.[0] === face && it.b?.[3] === 1)).toBe(true)
    // seat 3's view of the same table: the hole card hidden, nothing of its face anywhere
    const theirs: typeof v = { ...v, you: { ...v.you!, seat: 3 }, dealer: { ...v.dealer, cards: [v.dealer.cards[0]!], hidden: 1, hole_shown: null, total: 10 } }
    expect(frame(3, theirs).some((it) => it.a?.[0] === face)).toBe(false)
  })

  it('the Curinga: my hand draws the joker, and it shows the value it counts', async () => {
    const { t, views } = table('joker_hit')
    await t.feed(views.slice(0, 10))
    t.beats.length = 0
    await t.feed([views[10]!]) // TS 6C and the joker: 21
    const joker = () => t.scene.world.cards.get(handKey(2, 0, 2))!
    expect(steps(t, 'joker').map((b) => b.text)).toEqual(['s2:5'])
    expect(jokerValue(joker().cell)).toBe(5)
    // a snap shows the value at once
    const snap = makeScene()
    snap.snap(views[10]!, 2, NAMES)
    expect(jokerValue(snap.world.cards.get(handKey(2, 0, 2))!.cell)).toBe(5)
  })

  it('reduced motion: the frost and the joker land at once and end equal to the view', async () => {
    for (const name of ['faceup_mine', 'faceup_bot', 'joker_hit'] as const) {
      const { t, sc, views } = table(name, { reduced: true })
      for (const v of views) {
        t.ctl.apply(v, {})
        await idle(t)
        expect(t.scene.world.flyers, name).toEqual([])
        expect(tableOf(t.scene), name).toEqual(expected(v, sc.seat))
      }
    }
  })
})
