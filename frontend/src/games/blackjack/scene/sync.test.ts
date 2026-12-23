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
import { HOUSE_RULES, printLines } from './print'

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

    // the round's end of moving_19 with three bets queued behind it: the bets are snapped
    const b = table('moving_19')
    await b.t.feed(b.views.slice(0, 12))
    b.t.beats.length = 0
    for (const v of b.views.slice(12, 16)) b.t.ctl.apply(v, {})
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
  // the five-card fan, the joker, the settlement and the sweep
  for (const name of ['hit_stand_win', 'split_both_win', 'flag_me', 'flag_bot', 'free_split_four', 'five_cards', 'joker_dealt'] as const) {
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

  it('the insurance sends the last card back to the shoe and the token goes', async () => {
    const { t, views } = table('insurance_on_bust')
    await t.feed(views.slice(0, 10))
    expect(tableOf(t.scene).seats[2]!.token).toBe(true)
    t.beats.length = 0
    await t.feed([views[10]!]) // I use it: the 9 goes back
    expect(steps(t, 'insurance').map((b) => [b.text, b.cards])).toEqual([['s2', ['9S']]])
    expect(t.scene.world.cards.get(handKey(2, 0, 2))).toBeUndefined()
    expect(tableOf(t.scene).seats[2]!.token).toBe(false)
    expect(t.cartouches.some((c) => c.message === 'insured')).toBe(true)
  })

  it('the SEGURO tokens fly from the shoe to every seat that gained a use', async () => {
    const { t, views } = table('insurance_granted')
    await t.feed(views.slice(0, 12))
    t.beats.length = 0
    await t.feed([views[12]!]) // the round ends: Seguro de estouro gives everyone a use
    expect(steps(t, 'token').map((b) => b.text).sort()).toEqual(['s0', 's1', 's2', 's3', 's4', 's5'])
    expect(tableOf(t.scene).seats.every((s) => s.token)).toBe(true)
  })
})

describe('chaos as objects', () => {
  it('the cursed card scorches when dealt to a seat, the shoe smokes while the event lasts, and a cursed card dealt to the crupiê shows nothing', async () => {
    const { t, views } = table('cursed_to_me')
    await t.feed(views.slice(0, 9))
    // the shoe smokes, in mint
    t.scene.world.parts.length = 0
    t.scene.step(0.5)
    expect(t.scene.world.parts.some((p) => p.kind === 5 && (p.mintK ?? 0) > 0)).toBe(true)
    t.beats.length = 0
    await t.feed([views[9]!]) // I hit the cursed 7
    expect(steps(t, 'curse').map((b) => [b.text, b.cards])).toEqual([['s2', ['7S']]])
    expect(t.scene.world.cards.get(handKey(2, 0, 2))!.burn).toBe(-1)
    expect(t.cartouches.some((c) => c.message === 'marked me')).toBe(true)
    // the event ends: no smoke
    const off = table('two_active_one_queued')
    await off.t.feed(off.views.slice(0, 2))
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

  it('the moving target turns the dial a number at a time and reprints both lines', async () => {
    const { t, views } = table('moving_19')
    await t.feed(views.slice(0, 12))
    t.beats.length = 0
    const prints = t.scene.renderer.prints.length
    await t.feed([views[12]!]) // the round ends: Limite móvel 19 enters
    expect(steps(t, 'dial').map((b) => b.text)).toEqual(['20', '19'])
    expect(steps(t, 'reprint').map((b) => b.text)).toEqual(['first+second'])
    expect(t.scene.renderer.prints.slice(prints).map((p) => p.burn)).toEqual([true])
    expect(tableOf(t.scene).print).toEqual(printLines(19, 15, null, HOUSE_RULES, WORDS.print))
    t.beats.length = 0
    await t.feed(views.slice(13, 34)) // round 2, then the event expires at the end of it
    expect(steps(t, 'dial').map((b) => b.text)).toEqual(['20', '21'])
    expect(tableOf(t.scene).dial).toBeNull()
  })

  it('the drunk dealer\'s cards land askew and the glass stands by the shoe', async () => {
    const { t, views } = table('drunk_18')
    await t.feed(views.slice(0, 12))
    t.beats.length = 0
    await t.feed([views[12]!]) // Dealer bêbado enters
    expect(steps(t, 'glass')).toHaveLength(1)
    expect(steps(t, 'reprint').map((b) => b.text)).toEqual(['second'])
    expect(t.scene.table!.glass).toBe(1)
    const deal = views.findIndex((v, i) => i > 12 && v.phase === 'playing')
    await t.feed(views.slice(13, deal + 1))
    const c = t.scene.layout!, up = t.scene.world.cards.get(dealerKey(0))!
    const straight = dealerPose(c, 0, 2, true, false, false)
    expect(Math.hypot(up.p[0] - straight.p[0], up.p[2] - straight.p[2]) + Math.abs(yawOf(up.q) - yawOf(straight.q))).toBeGreaterThan(0.01)
  })

  it('the gala reprints the first arc in mint and fills the third, and both burn back when it ends', async () => {
    const { t, views } = table('gala_activation')
    const gala = (v: (typeof views)[number]) => v.events.active.some((e) => e.id === 'blackjack.gala_round')
    const enter = views.findIndex(gala), leave = views.findIndex((v, i) => i > enter && !gala(v))
    await t.feed(views.slice(0, enter))
    t.beats.length = 0
    let prints = t.scene.renderer.prints.length
    await t.feed([views[enter]!])
    expect(steps(t, 'reprint').map((b) => b.text)).toEqual(['first+third'])
    expect(t.scene.renderer.prints.slice(prints).map((p) => p.burn)).toEqual([true])
    expect(tableOf(t.scene).print).toEqual([{ text: 'BLACKJACK PAGA 3 PARA 1', ink: 'mint' }, { text: 'O DEALER PARA EM 17', ink: 'gold' }, { text: 'VITÓRIA PAGA 2 PARA 1', ink: 'mint' }])
    expect(t.scene.model!.rules.gala).toBe(true)
    await t.feed(views.slice(enter + 1, leave))
    t.beats.length = 0
    prints = t.scene.renderer.prints.length
    await t.feed([views[leave]!])
    expect(steps(t, 'reprint').map((b) => b.text)).toEqual(['first+third'])
    expect(t.scene.renderer.prints.slice(prints).map((p) => p.burn)).toEqual([true])
    expect(tableOf(t.scene).print).toEqual(printLines(21, 17, null, HOUSE_RULES, WORDS.print))
  })

  it('two events share the third arc', async () => {
    const { t, views } = table('flag_and_five')
    const both = views.findIndex((v) => v.events.active.length === 2)
    await t.feed(views.slice(0, both + 1))
    expect(tableOf(t.scene).print[2]).toEqual({ text: 'RENDIÇÃO · 5 CARTAS VENCEM', ink: 'mint' })
    expect(t.scene.model!.rules).toMatchObject({ surrender: true, five: true })
  })

  it("the gala brings the champagne bucket and warms the lamp, and the next boundary takes them away", async () => {
    const { t, views } = table('gala_activation')
    const gala = (v: (typeof views)[number]) => v.events.active.some((e) => e.id === 'blackjack.gala_round')
    const enter = views.findIndex(gala), leave = views.findIndex((v, i) => i > enter && !gala(v))
    await t.feed(views.slice(0, enter))
    const L = t.scene.world.lamp, frame = () => { t.scene.renderer.keepFrames = true; t.scene.frame(1 / 60); return t.scene.renderer.frames.at(-1)! }
    expect(t.scene.table!.objects.bucket).toBe(0)
    expect(frame().draws.some((d) => d.mesh === 'bucket')).toBe(false)
    t.beats.length = 0
    await t.feed([views[enter]!])
    expect(steps(t, 'bucket')).toHaveLength(1)
    expect(t.scene.table!.objects.bucket).toBe(1)
    expect(L.tcol).toEqual([1.0, 0.8, 0.5])
    // the bucket stands under the shoe with the crushed ice in it, a soft mint light under it
    const f = frame(), [bx, bz] = t.scene.layout!.objects.bucket
    expect(f.draws.find((d) => d.mesh === 'bucket')!.items[0]!.p).toEqual([bx, 0, bz])
    expect(f.draws.some((d) => d.mesh === 'ice' && d.glass)).toBe(true)
    expect(f.marks!.some(([x, z, , k]) => x === bx && z === bz && Math.abs(k! - 2.26) < 1e-9)).toBe(true)
    // the lamp's colour has eased toward the gala's gold over the staging; it eases, it never jumps
    expect(L.col[2]).toBeLessThan(0.6)
    L.col = [1.0, 0.86, 0.66]
    t.scene.step(0.1)
    expect(L.col[2]).toBeLessThan(0.66)
    expect(L.col[2]).toBeGreaterThan(0.6)
    await t.feed(views.slice(enter + 1, leave))
    expect(t.scene.table!.objects.bucket).toBe(1)
    t.beats.length = 0
    await t.feed([views[leave]!])
    expect(t.scene.table!.objects.bucket).toBe(0)
    expect(L.tcol).toEqual([1.0, 0.86, 0.66])
    expect(frame().draws.some((d) => d.mesh === 'bucket')).toBe(false)
  })

  it('a view that opens on the gala places the bucket and the lamp\'s tint at once', () => {
    const t = makeTable({ seat: 2 })
    t.scene.snap(SCENARIOS.gala_win.views[0]!, 2, NAMES)
    expect(t.scene.table!.objects.bucket).toBe(1)
    expect(t.scene.world.lamp.tcol).toEqual([1.0, 0.8, 0.5])
    t.scene.snap(SCENARIOS.hit_stand_win.views[0]!, 2, NAMES)
    expect(t.scene.table!.objects.bucket).toBe(0)
    expect(t.scene.world.lamp.tcol).toEqual([1.0, 0.86, 0.66])
  })

  it('my fifth card under the five-card rule opens my hand into a fan, shines it and stamps "5 cartas"', async () => {
    const { t, views } = table('five_cards')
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
    const { t, sc, views } = table('five_cards_ends_round')
    await t.feed(views.slice(0, -1))
    t.beats.length = 0
    await t.feed(views.slice(-1))
    const order = t.beats.map((b) => b.step)
    expect(steps(t, 'five').map((b) => b.text)).toEqual(['5 cartas'])
    expect(order.indexOf('five')).toBeLessThan(order.indexOf('hole'))
    expect(order.indexOf('five')).toBeLessThan(order.indexOf('mine'))
    expect(tableOf(t.scene)).toEqual(expected(views.at(-1)!, sc.seat))
  })

  it('reduced motion lands the bucket and the fan at once', async () => {
    const gala = table('gala_activation', { reduced: true })
    const enter = gala.views.findIndex((v) => v.events.active.some((e) => e.id === 'blackjack.gala_round'))
    // no time passes: each view is applied and the table is idle
    const at = async (t: Table, vs: (typeof gala.views)) => { for (const v of vs) { t.ctl.apply(v, {}); await idle(t) } }
    await at(gala.t, gala.views.slice(0, enter + 1))
    expect(gala.t.scene.table!.objects.bucket).toBe(1)
    const five = table('five_cards', { reduced: true })
    const fifth = five.views.findIndex((v) => v.seats[2]!.hands[0]?.five_card)
    await at(five.t, five.views.slice(0, fifth + 1))
    expect(steps(five.t, 'five')).toHaveLength(1)
    expect(Math.abs(yawOf(five.t.scene.world.cards.get(handKey(2, 0, 0))!.q))).toBeCloseTo(0.32, 6)
  })

  it('reduced motion: my surrender lifts and waves no flag, and still ends equal to the view', async () => {
    const { t, sc, views } = table('flag_me', { reduced: true })
    const i = views.findIndex((v) => v.seats[2]!.hands[0]?.surrendered)
    for (const v of views.slice(0, i + 1)) { t.ctl.apply(v, {}); await idle(t) }
    expect(steps(t, 'surrender')).toHaveLength(1)
    const O = t.scene.table!.objects
    expect(O.flag).toBe(1)
    expect([O.flagUp, O.flagWave, O.flagLift]).toEqual([0, 0, 0])
    expect(tableOf(t.scene)).toEqual(expected(views[i]!, sc.seat))
  })

  it('the deal lights a dot of the five-card rule as each of my cards lands', async () => {
    const { t, views } = table('five_cards')
    const deal = views.findIndex((v) => v.phase === 'playing')
    await t.feed(views.slice(0, deal))
    const prints = t.scene.renderer.prints.length
    await t.feed([views[deal]!])
    // one repaint per card of mine (the reconcile then finds nothing new to paint)
    expect(t.scene.renderer.prints.slice(prints).map((p) => p.burn)).toEqual([false, false])
    expect(t.scene.model!.marks.fiveLit).toBe(2)
  })

  it('the white flag comes in by my circle waving, stands still, and goes when the event ends', async () => {
    const { t, views } = table('flag_activation')
    const on = (v: (typeof views)[number]) => v.events.active.some((e) => e.id === 'blackjack.white_flag')
    const enter = views.findIndex(on), leave = views.findIndex((v, i) => i > enter && !on(v))
    await t.feed(views.slice(0, enter))
    t.beats.length = 0
    await t.feed([views[enter]!])
    expect(steps(t, 'flag')).toHaveLength(1)
    const O = t.scene.table!.objects
    expect(O.flag).toBe(1)
    // at rest it waves no more: the wave runs down with the clock
    expect(O.flagWave).toBe(0)
    O.flagWave = 1
    t.scene.step(0.4)
    expect(O.flagWave).toBeCloseTo(0.6, 6)
    await t.feed(views.slice(enter + 1, leave + 1))
    expect(O.flag).toBe(0)
  })

  it('my surrender: the flag lifts and waves, my cards go to the crupiê, half my bet comes back to my balance', async () => {
    const { t, sc, views } = table('flag_me')
    const i = views.findIndex((v) => v.seats[2]!.hands[0]?.surrendered)
    await t.feed(views.slice(0, i))
    t.beats.length = 0
    t.balances.length = 0
    t.gains.length = 0
    t.ctl.apply(views[i]!, {})
    await t.tick(0.25)
    expect(t.scene.table!.objects.flagLift).toBeGreaterThan(0.5)
    expect(t.scene.table!.objects.flagWave).toBeGreaterThan(1)
    await t.playAll()
    expect(steps(t, 'surrender').map((b) => b.text)).toEqual(['s2'])
    // 25 to the bank, 25 back: my balance runs from my chips less my bet up by the refund
    expect(t.balances).toEqual([[950, 975]])
    expect(t.gains).toEqual([-25])
    expect(t.cartouches.some((c) => c.message === 'msg rendeu 25')).toBe(true)
    // my cards and my chips are off the table; my lines say so
    const snap = tableOf(t.scene)
    expect(snap.seats[2]!.hands).toEqual([])
    expect(snap.piles).toEqual([0, 0, 0, 0, 0])
    expect(snap).toEqual(expected(views[i]!, sc.seat))
    expect(myLines(t.scene.model!, 10, WORDS)).toEqual(['Aposta 50', 'Rendeu'])
    // the flag settles back down
    expect(t.scene.table!.objects.flagLift).toBe(0)
    // the round's end: no rung for my hand, and my balance does not run again
    t.balances.length = 0
    await t.feed(views.slice(i + 1))
    expect(t.ladderLog.filter((b) => b.step === 'rung')).toEqual([])
    expect(t.balances).toEqual([])
    expect(tableOf(t.scene)).toEqual(expected(views.at(-1)!, sc.seat))
  })

  it("a bot's surrender: Rende on its tag, its cards on the middle stage, then to the crupiê, and what came back on its tag", async () => {
    const { t, sc, views } = table('flag_bot')
    const i = views.findIndex((v) => v.seats[0]!.hands[0]?.surrendered)
    await t.feed(views.slice(0, i))
    t.beats.length = 0
    await t.feed([views[i]!])
    expect(steps(t, 'surrender').map((b) => b.text)).toEqual(['s0'])
    expect(steps(t, 'say').map((b) => b.text)).toEqual(['s0:rende', 's0:rendeu 25'])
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

  it('stages my surrender and the settlement from one view', async () => {
    const { t, sc, views } = table('flag_ends_round')
    await t.feed(views.slice(0, -1))
    t.beats.length = 0
    t.ladderLog.length = 0
    t.balances.length = 0
    const end = views.at(-1)!
    await t.feed([end])
    const order = t.beats.map((b) => b.step)
    expect(steps(t, 'surrender').map((b) => b.text)).toEqual(['s5'])
    expect(order.indexOf('surrender')).toBeLessThan(order.indexOf('hole'))
    // a surrendered hand plays no rung at the settlement, and my balance runs once, to the view's chips
    expect(t.ladderLog.filter((b) => b.step === 'rung')).toEqual([])
    expect(t.balances).toEqual([[950, end.seats[5]!.chips]])
    expect(tableOf(t.scene)).toEqual(expected(end, sc.seat))
  })

  it("a dot of the five-card rule lit by a card repaints my circle without burning", async () => {
    const { t, views } = table('five_cards')
    const five = (v: (typeof views)[number]) => v.events.active.some((e) => e.id === 'blackjack.five_card_rule')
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

  it('Carta virada and Curinga say in the cartouche whom a played card serves', async () => {
    const mine = table('face_up_mine'), other = table('face_up_other')
    for (const { t, views } of [mine, other]) await t.feed(views.slice(0, views.findIndex((v) => v.events.active.some((e) => e.id === 'blackjack.face_up')) + 1))
    expect(mine.t.cartouches.at(-1)).toMatchObject({ name: 'blackjack.face_up', desc: 'short blackjack.face_up me' })
    expect(other.t.cartouches.at(-1)).toMatchObject({ name: 'blackjack.face_up', desc: 'short blackjack.face_up other' })
  })

  it('two active events read as one cartouche, and the pill names who played and how many wait', async () => {
    const { t, views } = table('two_active_one_queued')
    await t.feed(views.slice(0, 1))
    const c = t.cartouches.at(-1)!
    expect(c.name).toBe('tiny blackjack.drunk_dealer18 + tiny blackjack.moving_target19')
    expect(c.desc).toBe('Line blackjack.drunk_dealer · line blackjack.moving_target')
    expect(c.next).toBe(`next blackjack.cursed_card · ${NAMES[4]!.name} · 0`)
    // one active: its name and short line
    const one = table('cursed_to_me')
    await one.t.feed(one.views.slice(0, 1))
    expect(one.t.cartouches.at(-1)).toMatchObject({ name: 'blackjack.cursed_card', desc: 'short blackjack.cursed_card', next: null })
  })

  it('a card played by a bot shows on the stage with its plate, then flies to the cartouche', async () => {
    const { t, views } = table('play_card_bot')
    await t.feed(views.slice(0, 1))
    t.beats.length = 0
    const fires = t.cartouches.at(-1)!.fire
    await t.feed([views[1]!])
    expect(steps(t, 'played').map((b) => [b.text, b.cards, b.sig])).toEqual([['s0', ['blackjack.bust_insurance'], false]])
    expect(steps(t, 'say').map((b) => b.text)).toContain('s0:plays blackjack.bust_insurance')
    const order = t.beats.map((b) => b.step)
    expect(order.indexOf('played')).toBeLessThan(order.indexOf('cartouche'))
    expect(t.cartouches.at(-1)!.fire).toBeGreaterThan(fires)
    expect(t.cartouches.at(-1)!.next).toBe(`next blackjack.bust_insurance · ${NAMES[0]!.name} · 0`)
    // mine leaves my fan for the cartouche
    const me = table('play_card_me')
    await me.t.feed(me.views.slice(0, 1))
    me.t.beats.length = 0
    await me.t.feed([me.views[1]!])
    expect(steps(me.t, 'played').map((b) => [b.text, b.cards, b.sig])).toEqual([['s2', ['blackjack.moving_target'], true]])
    expect(me.t.cartouches.at(-1)!.next).toBe('next blackjack.moving_target · you · 0')
  })

  it('the Draft\'s card stands in the crupiê\'s box', async () => {
    const { t, views } = table('draft_revealed')
    await t.feed(views.slice(0, 12))
    t.beats.length = 0
    await t.feed([views[12]!])
    // whichever card the Draft drew (from the rooms' ten 21 cards since rules_version 8)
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
    for (const name of ['others_hit_double_bust_split', 'moving_19', 'insurance_granted', 'flag_me', 'flag_bot', 'flag_ends_round'] as const) {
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
  it('my discard scorches the card where it stands, and the fan closes up without it', async () => {
    const { t, views } = table('draft_won_fourth_card', { reduced: true })
    await t.feed(views.slice(0, 25)) // the match ends: my hand holds four
    expect(t.scene.model!.myChaos).toHaveLength(4)
    await t.feed([views[25]!]) // I discarded the first
    expect(steps(t, 'discarded').map((b) => [b.text, b.cards])).toEqual([['0', ['blackjack.moving_target']]])
    expect([...t.scene.world.cards.keys()].filter((k) => k.startsWith('burn:'))).toEqual([])
    expect(t.scene.model!.myChaos).toEqual(views[25]!.you!.chaos_hand)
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
  const FREE = 'blackjack.free_split'
  /** The pile of my hand h under the Divisão livre: my circle, then the small circles in order. */
  const pileOf = (t: Table, h: number) => (h === 0 ? 0 : t.scene.world.N + h)
  const shown = (t: Table) => t.scene.world.piles.bet.map((p) => p.shown)
  /** Plays a view on, a twentieth of a second at a time, calling `each` after every step. */
  const watch = async (t: Table, view: (typeof SCENARIOS)[ScenarioName]['views'][number], each: () => void) => {
    t.ctl.apply(view, {})
    for (let i = 0; i < 400 && t.ctl.busy; i++) { await t.tick(0.05); each() }
    await t.playAll()
  }

  it('the blade slides out of the shoe and lies down by my circle, and goes when the event ends', async () => {
    const { t, views } = table('free_activation')
    const on = (v: (typeof views)[number]) => v.events.active.some((e) => e.id === FREE)
    const enter = views.findIndex(on), leave = views.findIndex((v, i) => i > enter && !on(v))
    await t.feed(views.slice(0, enter))
    t.beats.length = 0
    const O = t.scene.table!.objects, c = t.scene.layout!
    const flight: [number, number][] = []
    await watch(t, views[enter]!, () => { if (O.bladeAt) flight.push([O.bladeAt.p[0], O.bladeAt.p[2]]) })
    // in flight from the shoe to its place by my circle
    expect(flight.length).toBeGreaterThan(3)
    const near = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)
    expect(near(flight[0]!, [c.shoe[0], c.shoe[1]])).toBeLessThan(near(flight[0]!, c.objects.blade))
    expect(near(flight.at(-1)!, c.objects.blade)).toBeLessThan(0.3)
    expect(O.blade).toBe(1)
    expect(steps(t, 'blade').map((b) => b.text)).toEqual(['in'])
    expect(O.bladeAt).toBeNull()
    await t.feed(views.slice(enter + 1, leave + 1))
    expect(O.blade).toBe(0)
  })

  it('my free split of two different cards: the blade parts them with a mint spark, the small circle burns in, my second stack goes into it', async () => {
    const { t, sc, views } = table('free_split_differ')
    await t.feed(views.slice(0, 9))
    t.beats.length = 0
    const prints = t.scene.renderer.prints.length
    const O = t.scene.table!.objects, mid = t.scene.layout!.my.cards
    let closest = Infinity
    await watch(t, views[9]!, () => { if (O.bladeAt) closest = Math.min(closest, Math.abs(O.bladeAt.p[0] - mid[0])) })
    // it went to my cards, between the two
    expect(closest).toBeLessThan(0.5)
    expect(steps(t, 'blade').map((b) => b.text)).toEqual(['spark'])
    expect(t.scene.table!.objects.bladeAt).toBeNull()
    // the new small circle burns into the felt
    expect(t.scene.renderer.prints.slice(prints).some((p) => p.burn)).toBe(true)
    expect(shown(t)[pileOf(t, 1)]).toBe(50)
    expect(shown(t)[t.scene.world.N]).toBe(0)
    expect(tableOf(t.scene)).toEqual(expected(views[9]!, sc.seat))
  })

  it("a bot's free split of two different cards says Divide livre on its tag", async () => {
    const { t, views } = table('free_split_differ')
    await t.feed(views.slice(0, 12))
    t.beats.length = 0
    await t.feed([views[12]!])
    expect(steps(t, 'say').map((b) => b.text)).toContain('s3:freeSplit 17')
  })

  it('four hands of mine: the one in play large in my band, the others small on a row above with their plates, each stack in its own circle', async () => {
    const { t, sc, views } = table('free_split_four')
    await t.feed(views.slice(0, 13))
    const c = t.scene.layout!, w = t.scene.world
    const at = (h: number, k = 0) => w.cards.get(handKey(2, h, k))!
    // hand 2 of 4 is mine to play
    expect(at(1).p[2]).toBeCloseTo(c.my.cards[1], 3)
    expect(at(1).s).toBeCloseTo(c.S.me, 6)
    for (const h of [0, 2, 3]) { expect(at(h).p[2]).toBeCloseTo(c.row.z, 3); expect(at(h).s).toBeCloseTo(c.row.sc, 6) }
    expect(at(0).p[0]).toBeLessThan(at(2).p[0])
    expect(at(2).p[0]).toBeLessThan(at(3).p[0])
    expect(tableOf(t.scene).myPlates).toEqual(['Mão 1 · 18', null, 'Mão 3 · 17', 'Mão 4 · 18'])
    expect(myLines(t.scene.model!, 10, WORDS)).toEqual(['Mão 2 de 4 · 18'])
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
    const { t, views } = table('free_split_differ')
    await t.feed(views.slice(0, -1))
    const prints = t.scene.renderer.prints.length
    await t.feed([views.at(-1)!])
    expect(t.scene.renderer.prints.slice(prints).some((p) => p.burn)).toBe(true)
    expect(t.scene.table!.model.marks.extraHands).toBe(0)
  })

  it('my four hands settle one by one, each large in my band while its rung plays', async () => {
    const { t, sc, views } = table('free_split_four')
    await t.feed(views.slice(0, -1))
    t.ladderLog.length = 0
    await t.feed([views.at(-1)!])
    expect(t.ladderLog.filter((b) => b.step === 'focus').map((b) => b.text)).toEqual(['0', '1', '2', '3'])
    expect(tableOf(t.scene)).toEqual(expected(views.at(-1)!, sc.seat))
  })

  it('reduced motion: the blade, the split and four hands land at once and end equal to the view', async () => {
    for (const name of ['free_activation', 'free_split_four', 'free_split_middle'] as const) {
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

  it("Carta virada for everyone: the hole card comes face up with a mint edge and no peek; on the crupiê's turn it only lights", async () => {
    const { t, views } = table('face_up_all')
    await t.feed(views.slice(0, 6))
    t.beats.length = 0
    await t.feed([views[6]!])
    const o = hole(t)
    expect([faceDown(o.q), o.code, o.mint]).toEqual([false, '7H', 1])
    expect(steps(t, 'peek')).toEqual([])
    expect(steps(t, 'deal')[0]!.cards).toContain('7H')
    expect(steps(t, 'mirror').map((b) => b.text)).toEqual(['glint'])
    await t.feed(views.slice(7, 12))
    t.beats.length = 0
    // until it has lit (the sweep then takes every card face down)
    let down = false
    await watch(t, views[12]!, () => { const c = t.scene.world.cards.get(dealerKey(1)); if (!steps(t, 'hole').length && c?.vis && faceDown(c.q)) down = true })
    expect(down).toBe(false)
    expect(steps(t, 'hole').map((b) => b.text)).toEqual(['lit'])
  })

  it("my Carta virada: the hole card lies face down as frosted glass with its face behind it, the cartouche says only I see it; on the crupiê's turn the glass clears, then it turns", async () => {
    const { t, views } = table('face_up_mine')
    await t.feed(views.slice(0, 6))
    t.beats.length = 0
    await t.feed([views[6]!])
    const o = hole(t)
    expect([faceDown(o.q), o.cell, o.burn, o.mint]).toEqual([true, faceCell('7H'), 1, 0.8])
    expect(t.cartouches.some((c) => c.message === 'short blackjack.face_up me')).toBe(true)
    // the house still peeks under its ten
    expect(steps(t, 'peek')).toHaveLength(1)
    await t.feed(views.slice(7, 12))
    let clearFirst: boolean | null = null
    await watch(t, views[12]!, () => { const c = t.scene.world.cards.get(dealerKey(1)); if (clearFirst === null && c?.vis && !faceDown(c.q)) clearFirst = c.burn === 0 })
    expect(clearFirst).toBe(true)
  })

  it("the crupiê's natural under the Carta virada: open, it shows at once with no peek; frosted, the glass clears before it turns", async () => {
    for (const [shown, bends] of [['all', false], ['you', true]] as const) {
      const sc = SCENARIOS.dealer_natural
      const views = sc.views.map((v) => (v.phase === 'betting' && !v.last_round ? { ...v, dealer: { ...v.dealer, hole_shown: shown } } : v))
      const t = makeTable({ seat: sc.seat })
      await t.feed(views.slice(0, 6))
      t.beats.length = 0
      let bent = false, turnedFrosted = false
      await watch(t, views[6]!, () => {
        const c = t.scene.world.cards.get(dealerKey(1))
        if (!c?.vis || steps(t, 'sweep').length) return
        if (c.bend > 0.5) bent = true
        if (!faceDown(c.q) && c.burn > 0) turnedFrosted = true
      })
      expect(steps(t, 'peek').map((b) => b.text), shown).toEqual(['natural'])
      expect(bent, shown).toBe(bends)
      expect(steps(t, 'hole').map((b) => b.text), shown).toEqual(shown === 'all' ? [] : ['fast'])
      expect(turnedFrosted, shown).toBe(false)
    }
  })

  it("another seat's Carta virada: an ordinary back for me, and the mirror by the crupiê's box", async () => {
    const { t, views } = table('face_up_other')
    await t.feed(views.slice(0, 7))
    const o = hole(t)
    expect([faceDown(o.q), o.cell === o.back, o.burn, o.mint]).toEqual([true, true, 0, 0])
    expect(t.cartouches.some((c) => c.message?.includes('face_up'))).toBe(false)
    expect(t.scene.table!.objects.mirror).toBe(1)
  })

  it("the frosted hole card keeps its face out of other seats' frames", () => {
    const v = SCENARIOS.face_up_mine.views[6]!
    const frame = (seat: number, view: typeof v) => {
      const scene = makeScene()
      scene.snap(view, seat, NAMES)
      return buildDraws(scene.world, scene.table!, scene.layout!.scale).filter((d) => d.mesh === 'card').flatMap((d) => d.items)
    }
    // mine: face down, its face's cell behind the frost
    expect(frame(2, v).some((it) => it.a?.[0] === faceCell('7H') && it.b?.[3] === 1)).toBe(true)
    // seat 3's view of the same table: the hole card hidden, nothing of its face anywhere
    const theirs: typeof v = { ...v, you: { ...v.you!, seat: 3 }, dealer: { ...v.dealer, cards: ['TC'], hidden: 1, hole_shown: null, total: 10 } }
    expect(frame(3, theirs).some((it) => it.a?.[0] === faceCell('7H'))).toBe(false)
  })

  it('the Curinga: my joker leaves the shoe with the bell, shows 11 at the deal, then clicks down to 7 a step at a time after the 9', async () => {
    const { t, views } = table('joker_dealt')
    await t.feed(views.slice(0, 6))
    const O = t.scene.table!.objects, joker = () => t.scene.world.cards.get(handKey(2, 0, 0))!
    let swung = false
    await watch(t, views[6]!, () => { if (O.bellSwing > 0) swung = true })
    expect(swung).toBe(true)
    expect(jokerValue(joker().cell)).toBe(11)
    await t.feed(views.slice(7, 9))
    t.beats.length = 0
    const seen: number[] = []
    await watch(t, views[9]!, () => { const v = jokerValue(joker().cell); if (seen.at(-1) !== v) seen.push(v) })
    expect(seen).toEqual([11, 10, 9, 8, 7])
    expect(steps(t, 'joker').map((b) => b.text)).toEqual(['s2:7'])
    // a snap shows the value at once
    const snap = makeScene()
    snap.snap(views[9]!, 2, NAMES)
    expect(jokerValue(snap.world.cards.get(handKey(2, 0, 0))!.cell)).toBe(7)
  })

  it("the bots' jokers click too, each in its own column", async () => {
    const { t, sc, views } = table('joker_bot')
    await t.feed(views.slice(0, 8))
    t.beats.length = 0
    await t.feed([views[8]!])
    expect(steps(t, 'joker').map((b) => b.text)).toEqual(['s0:3'])
    expect(tableOf(t.scene)).toEqual(expected(views[8]!, sc.seat))
  })

  it('the Curinga and a king sign as a blackjack', async () => {
    const { t, views } = table('joker_natural')
    await t.feed(views.slice(0, -1))
    t.ladderLog.length = 0
    await t.feed([views.at(-1)!])
    expect(t.ladderLog.filter((b) => b.step === 'rung').map((b) => b.text)).toEqual(['blackjack'])
  })

  it('the bell comes in with the Curinga and goes when it ends; the mirror with the Carta virada', async () => {
    for (const [id, obj, beat] of [['blackjack.joker', 'bell', 'bell'], ['blackjack.face_up', 'mirror', 'mirror']] as const) {
      // joker_activation's event, renamed for the mirror
      const views = SCENARIOS.joker_activation.views.map((v) => ({ ...v, events: { ...v.events, active: v.events.active.map((e) => ({ ...e, id })) } }))
      const t = makeTable({ seat: 2 })
      const on = (v: (typeof views)[number]) => v.events.active.length > 0
      const enter = views.findIndex(on), leave = views.findIndex((v, i) => i > enter && !on(v))
      await t.feed(views.slice(0, enter))
      t.beats.length = 0
      await t.feed([views[enter]!])
      expect(steps(t, beat).map((b) => b.text), id).toEqual(['in'])
      expect(t.scene.table!.objects[obj], id).toBe(1)
      await t.feed(views.slice(enter + 1, leave + 1))
      expect(t.scene.table!.objects[obj], id).toBe(0)
    }
  })

  it('reduced motion: the open hole card, the frost and the jokers land at once and end equal to the view', async () => {
    for (const name of ['face_up_all', 'face_up_mine', 'joker_dealt', 'joker_bot'] as const) {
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
