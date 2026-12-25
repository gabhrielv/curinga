import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Beat, CardObj } from '../../kit/scene/world'
import { frameOf, TRAY_CHIP } from './build'
import { expected, makeTable, SCENARIOS, type ScenarioName, tableOf, type Table } from './harness'
import { type MyHand, playMine, rungOf } from './ladder'
import { chaosKey, STAKE_KEY } from './place'

beforeEach(() => { vi.useFakeTimers(); gsap.ticker.remove(gsap.updateRoot) })
afterEach(() => {
  gsap.globalTimeline.clear()
  gsap.globalTimeline.timeScale(1)
  gsap.ticker.add(gsap.updateRoot)
  vi.useRealTimers()
})

/** The ladder's steps as words: "step" or "step:text". */
const said = (log: Beat[]) => log.map((b) => (b.text === undefined ? b.step : `${b.step}:${b.text}`))

/** A scenario played up to its last round's end, then that end alone: the table, the ladder's log of
 * that end, and the views around it. */
async function lastEnd(name: ScenarioName, o: { reduced?: boolean } = {}): Promise<{ t: Table; end: (typeof SCENARIOS)[ScenarioName]['views'][number]; me: number; stake: CardObj | undefined }> {
  const sc = SCENARIOS[name]
  const views = sc.views
  let at = -1
  views.forEach((v, i) => { if (i && v.last_round && v.last_round.round !== views[i - 1]!.last_round?.round) at = i })
  const t = makeTable({ seat: sc.seat, ...(o.reduced ? { reduced: true } : {}) })
  await t.feed(views.slice(0, at))
  const stake = t.scene.world.cards.get(STAKE_KEY)
  t.ladderLog.length = 0
  t.balances.length = 0
  t.balanceMs.length = 0
  t.gains.length = 0
  await t.feed([views[at]!])
  return { t, end: views[at]!, me: sc.seat!, stake }
}

/** Plays the table until a staging called outside the controller is over. */
async function played(t: Table, p: Promise<void>): Promise<void> {
  let over = false
  void p.then(() => { over = true })
  for (let i = 0; i < 50 && !over; i++) await t.playAll()
  await p
}

const COMMON2 = ['light', 'light']
const collect = (pay: number, bet: number) => [`pay:${pay}`, `stamp:+${pay}`, `collect:${bet + pay}`, 'balance']

describe('the ladder of my wins (spec §5.8)', () => {
  it('lose: the cards go dark, a thud, the chips go to the house', async () => {
    const { t } = await lastEnd('lose')
    expect(said(t.ladderLog)).toEqual(['rung:lose', 'dark', 'thud', 'toBank:50', 'gain:-50'])
  })

  it('push: "Empate" in small brass, the chips come back', async () => {
    const { t } = await lastEnd('push')
    expect(said(t.ladderLog)).toEqual(['rung:push', 'stamp:Empate', 'back:50', 'balance'])
  })

  it('the common win: each card catches the light, "+N" in brass, the chips clack in the circle', async () => {
    const { t } = await lastEnd('hit_stand_win')
    expect(said(t.ladderLog)).toEqual(['rung:win', 'light', 'light', 'light', ...collect(50, 50)])
  })

  it('the crupiê busted: the common win, sparks on its cards and the "+N" with a wave', async () => {
    const { t } = await lastEnd('dealer_bust')
    expect(said(t.ladderLog)).toEqual(['rung:dealer_bust', ...COMMON2, 'sparks', 'pay:50', 'stamp:+50', 'wave', 'collect:100', 'balance'])
  })

  it('a double won: the sideways card rises, rings climb in three notes, "Dobrou!", leaf and a bigger rain', async () => {
    const { t } = await lastEnd('double_win')
    expect(said(t.ladderLog)).toEqual(['rung:double', 'rise', 'rings', 'note', 'note', 'note', 'stamp:Dobrou!', 'wave', 'shake', 'leaf', 'pay:100', 'gain:100', 'collect:200', 'balance'])
  })

  it('21 in three cards: rings from each card on a climbing note, the target in brass, a chord and leaf', async () => {
    const { t } = await lastEnd('twenty_one_in_three')
    expect(said(t.ladderLog)).toEqual(['rung:twenty_one', 'rings', 'note', 'rings', 'note', 'rings', 'note', 'stamp:21', 'wave', 'chord', 'shake', 'leaf', 'pay:50', 'gain:50', 'collect:100', 'balance'])
  })

  it('blackjack: the room dims, the two rise, a gold arc, "Blackjack" with a hit-stop and a shake, fanfare, leaf, the biggest rain', async () => {
    const { t } = await lastEnd('blackjack')
    expect(said(t.ladderLog)).toEqual(['rung:blackjack', 'dim', 'rise', 'rise', 'arc', 'stamp:Blackjack', 'wave', 'hitstop', 'shake', 'fanfare', 'leaf', 'pay:75', 'gain:75', 'collect:125', 'balance'])
  })

  it('both hands of a split won: "As duas!" and leaf after the two', async () => {
    const { t } = await lastEnd('split_both_win')
    expect(said(t.ladderLog)).toEqual(['rung:win', ...COMMON2, ...collect(50, 50), 'rung:win', ...COMMON2, ...collect(50, 50), 'both', 'stamp:As duas!', 'wave', 'leaf', 'shake'])
  })

  it('three in a row: "3 seguidas", a climbing arpeggio, more leaf and the camera leaning in', async () => {
    const { t } = await lastEnd('streak_3')
    expect(said(t.ladderLog)).toEqual(['rung:win', ...COMMON2, ...collect(50, 50), 'streak:3', 'arpeggio', 'leaf', 'shake', 'zoom', 'stamp:3 seguidas', 'wave'])
    expect(t.ctl.streak).toBe(3)
  })

  it('five in a row: the room darkens, a spotlight on my cards, a gong and a rain of leaf', async () => {
    const { t } = await lastEnd('streak_5')
    expect(said(t.ladderLog)).toEqual(['rung:win', ...COMMON2, ...collect(60, 60), 'streak:5', 'arpeggio', 'leaf', 'shake', 'zoom', 'stamp:5 seguidas', 'wave', 'dim', 'spot', 'gong', 'rain'])
    // the room is lit again once the layer is over
    const fx = t.scene.world.fx
    expect([fx.dim, fx.spotK, fx.zoom, fx.spot]).toEqual([0, 0, 0, null])
  })

  it('the gala pays in two stacks: the house\'s, then as many again from the bank, and the balance ends on the view\'s chips', async () => {
    const { t, end, me } = await lastEnd('gala_win')
    const log = said(t.ladderLog)
    // a win of 50 on 50 paid twice over: 100, in two flights of 50 (the sum in brass lands between them, as in the mockup)
    expect(log.filter((x) => /^(pay|galaPay|stamp|collect):/.test(x))).toEqual(['pay:50', 'stamp:+100', 'galaPay:50', 'collect:150'])
    expect(t.balances.at(-1)).toEqual([end.seats[me]!.chips - 150, end.seats[me]!.chips])
    // the hand's multiplier reaches the ladder
    expect(end.last_round!.seats.find((x) => x.seat === me)!.hands.map((h) => h.multiplier)).toEqual([2])
  })

  it('an odd gala pay splits with the larger half first', async () => {
    const tb = makeTable({ seat: 2 })
    await tb.feed(SCENARIOS.hit_stand_win.views.slice(0, -1))
    const win: MyHand = { outcome: 'win', cards: ['TS', '9H'], total: 19, bet: 75, doubled: false, cursedAt: null, delta: 150, toll: 0, mult: 2 }
    tb.ladderLog.length = 0
    await played(tb, playMine(tb.stage, { hands: [win], target: 21, dealerBust: false, delta: 150, bonus: 0, streak: 1, from: 925, to: 1150 }))
    expect(said(tb.ladderLog).filter((x) => /^(pay|galaPay):/.test(x))).toEqual(['pay:75', 'galaPay:75'])
    const odd: MyHand = { ...win, bet: 25, delta: 75 }
    tb.ladderLog.length = 0
    await played(tb, playMine(tb.stage, { hands: [odd], target: 21, dealerBust: false, delta: 75, bonus: 0, streak: 1, from: 925, to: 1025 }))
    expect(said(tb.ladderLog).filter((x) => /^(pay|galaPay):/.test(x))).toEqual(['pay:38', 'galaPay:37'])
  })

  it('the first rung that fits wins, in the mockup\'s order: blackjack, the double, 21 in three or more, the common win', () => {
    const h = (o: Partial<MyHand>): MyHand => ({ outcome: 'win', cards: ['TS', '9H'], total: 19, bet: 50, doubled: false, cursedAt: null, delta: 50, toll: 0, mult: 1, ...o })
    expect(rungOf(h({ outcome: 'blackjack', cards: ['AS', 'KH'], total: 21, delta: 75 }), 21, true)).toBe('blackjack')
    // a doubled 21 in three cards plays the double
    expect(rungOf(h({ cards: ['5S', '6H', 'TC'], total: 21, doubled: true, bet: 100, delta: 100 }), 21, false)).toBe('double')
    expect(rungOf(h({ cards: ['5S', '6H', 'TC'], total: 21 }), 21, true)).toBe('twenty_one')
    // the round's target, not 21: a three-card 19 under Limite móvel 19
    expect(rungOf(h({ cards: ['5S', '4H', 'TC'], total: 19 }), 19, false)).toBe('twenty_one')
    expect(rungOf(h({ cards: ['5S', '4H', 'TC'], total: 19 }), 21, false)).toBe('win')
    // a 21 in two cards that is not a natural (a split's ace) is a common win
    expect(rungOf(h({ cards: ['AS', 'KH'], total: 21 }), 21, false)).toBe('win')
    expect(rungOf(h({}), 21, true)).toBe('dealer_bust')
    expect(rungOf(h({}), 21, false)).toBe('win')
    expect(rungOf(h({ outcome: 'push', delta: 0 }), 21, true)).toBe('push')
    expect(rungOf(h({ outcome: 'lose', delta: -50 }), 21, false)).toBe('lose')
    expect(rungOf(h({ outcome: 'bust', delta: -50 }), 21, false)).toBe('bust')
  })

  it('the chips pay into my circle, then run to the balance, and onBalance counts up to the view\'s chips', async () => {
    const { t, end, me } = await lastEnd('blackjack')
    const log = said(t.ladderLog)
    // 75 from the house lands on my 50 before the circle runs to the balance
    expect(log.indexOf('pay:75')).toBeLessThan(log.indexOf('collect:125'))
    expect(t.balances).toEqual([[end.seats[me]!.chips - 75 - 50, end.seats[me]!.chips]])
    expect(t.balanceMs).toEqual([1000])
    // every round of every scenario ends on the view's chips
    for (const name of Object.keys(SCENARIOS) as ScenarioName[]) {
      const sc = SCENARIOS[name]
      if (sc.seat === null) continue
      const tb = makeTable({ seat: sc.seat })
      await tb.feed(sc.views, (i) => {
        const v = sc.views[i]!, before = sc.views[i - 1]
        if (!before || !v.last_round || v.last_round.round === before.last_round?.round) return
        if (tb.balances.length) expect(tb.balances.at(-1)![1], `${name} view ${i}`).toBe(v.seats[sc.seat!]!.chips)
        tb.balances.length = 0
      })
      tb.ctl.dispose()
    }
  })

  it('my balance never runs below zero, and always ends on the server\'s chips', async () => {
    // a cursed loss can cost more than my stack: 80 chips, a bet of 50, the toll of 50 (the server clamps to −80)
    const lost = makeTable({ seat: 2 })
    await lost.feed(SCENARIOS.lose.views.slice(0, -1))
    const hand: MyHand = { outcome: 'lose', cards: ['TS', '6H'], total: 16, bet: 50, doubled: false, cursedAt: 0, delta: -100, toll: 50, mult: 1 }
    await played(lost, playMine(lost.stage, { hands: [hand], target: 21, dealerBust: false, delta: -80, bonus: 0, streak: 0, from: 30, to: 0 }))
    expect(lost.balances.flat().every((v) => v >= 0)).toBe(true)
    expect(lost.balances.at(-1)![1]).toBe(0)
    // whatever the parts add up to, the last word is the server's
    const won = makeTable({ seat: 2 })
    await won.feed(SCENARIOS.hit_stand_win.views.slice(0, -1))
    const win: MyHand = { outcome: 'win', cards: ['TS', '2H', '7C'], total: 19, bet: 50, doubled: false, cursedAt: null, delta: 50, toll: 0, mult: 1 }
    await played(won, playMine(won.stage, { hands: [win], target: 21, dealerBust: false, delta: 50, bonus: 0, streak: 1, from: 950, to: 1080 }))
    expect(won.balances).toEqual([[950, 1050], [1050, 1080]])
  })

  it('the curse toll floats one chip to the bank and the cartouche says it', async () => {
    const { t, end, me } = await lastEnd('cursed_split')
    const toll = end.last_round!.seats.find((s) => s.seat === me)!.hands[0]!.toll
    expect(toll).toBe(50)
    // the cursed hand wins and pays its toll, then the other ties
    expect(said(t.ladderLog).filter((x) => /^(rung|toll|chip|gain)/.test(x))).toEqual(['rung:win', `toll:${toll}`, 'chip', `gain:-${toll}`, 'rung:push'])
    expect(t.cartouches.some((c) => c.message === `toll ${toll}`)).toBe(true)
    // my balance: up by the win, then down by the toll, to the view's chips
    const after = end.seats[me]!.chips
    expect(t.balances.at(-1)![1]).toBe(after)
  })

  it('a push neither adds to the streak nor resets it', async () => {
    // streak_3 with its second round a push: a win, a push, a win
    const sc = structuredClone(SCENARIOS.streak_3)
    for (const v of sc.views) {
      const mine = v.last_round?.round === 2 ? v.last_round.seats.find((x) => x.seat === sc.seat)! : null
      if (mine) { mine.delta = 0; for (const h of mine.hands) Object.assign(h, { outcome: 'push', delta: 0 }) }
    }
    const t = makeTable({ seat: sc.seat })
    const streaks: number[] = []
    await t.feed(sc.views, (i) => {
      const v = sc.views[i]!, before = sc.views[i - 1]
      if (before && v.last_round && v.last_round.round !== before.last_round?.round) streaks.push(t.ctl.streak)
    })
    expect(streaks).toEqual([1, 1, 2])
  })
})

describe('the end of the match (spec §5.11)', () => {
  it('match_won rains gold leaf and the stake flies to me', async () => {
    const { t } = await lastEnd('match_won')
    const log = said(t.ladderLog)
    expect(log.slice(log.indexOf('victory'))).toEqual(['victory', 'fanfare', expect.stringMatching(/^rain:\d+$/)])
    expect(Number(log.find((x) => x.startsWith('rain:'))!.slice(5))).toBeGreaterThan(0)

    // I win the match and the Draft's card: it flies from the crupiê's box into my fan as the new card
    const d = await lastEnd('draft_won_fourth_card')
    const steps = said(d.t.ladderLog)
    expect(steps.slice(steps.indexOf('victory'))).toEqual(['victory', 'fanfare', expect.stringMatching(/^rain:/), 'award:0'])
    const award = d.t.ladderLog.find((b) => b.step === 'award')!
    const fourth = d.t.scene.world.cards.get(chaosKey(3))!
    expect(award.at!.map((x) => +x.toFixed(3))).toEqual(fourth.p.map((x) => +x.toFixed(3)))
    // the card that flew is the one that stays (no other pops in where it landed)
    expect(fourth).toBe(d.stake)
    expect(tableOf(d.t.scene)).toEqual(expected(d.end, 2))
    expect(tableOf(d.t.scene).stake).toBe(null)
  })

  it('match_lost cools the lamp', async () => {
    const { t } = await lastEnd('match_lost')
    const log = said(t.ladderLog)
    expect(log.slice(log.indexOf('defeat'))).toEqual(['defeat', 'cool', 'dim'])
    expect(log).not.toContain('victory')
    // the room stays dark under the podium: no celebration
    expect(t.scene.world.fx.dim).toBeCloseTo(0.35)
    expect(t.scene.world.leaves).toEqual([])
  })

  it('the ceremony plays before the table tells the room it is done', async () => {
    const { t } = await lastEnd('match_won')
    expect(t.staging.at(-1)).toBe(false)
    expect(t.ladderLog.some((b) => b.step === 'victory')).toBe(true)
  })
})

describe('reduced motion', () => {
  it('reduced motion: no leaf, rain or zoom, and the balance lands at once', async () => {
    for (const name of ['blackjack', 'double_win', 'streak_5', 'split_both_win', 'match_won', 'cursed_split', 'gala_win'] as const) {
      const { t, end, me } = await lastEnd(name, { reduced: true })
      const log = said(t.ladderLog)
      for (const step of ['leaf', 'rain', 'zoom', 'shake', 'wave', 'hitstop', 'sparks']) expect(log.filter((x) => x.split(':')[0] === step), `${name} ${step}`).toEqual([])
      expect(t.scene.world.leaves, name).toEqual([])
      expect(t.scene.world.fx.zoom, name).toBe(0)
      expect(t.balanceMs.every((ms) => ms === 0), name).toBe(true)
      expect(t.balances.at(-1)?.[1], name).toBe(end.seats[me]!.chips)
      // the words still land: the rung's brass
      expect(log.some((x) => x.startsWith('stamp:')), name).toBe(true)
    }
  })
})

describe('the frame', () => {
  it('the spotlight of five in a row reaches the frame', () => {
    const t = makeTable({ seat: 2 })
    t.scene.snap(SCENARIOS.streak_5.views[0]!, 2, [])
    const w = t.scene.world, tb = t.scene.table!
    expect(frameOf(w, tb, t.scene.renderer.camera).spotW).toBeUndefined()
    w.fx.spot = [0.2, -3.1, 2.2]
    w.fx.spotK = 0.7
    const f = frameOf(w, tb, t.scene.renderer.camera)
    expect(f.spotW).toEqual([0.2, -3.1, 2.2, 0.7])
    expect(f.post.spotPx?.[3]).toBe(0.7)
  })

  it('the chips of the bet are bright by their own light, and the picture keeps its edges dark once bets close', () => {
    const t = makeTable({ seat: 2 })
    const views = SCENARIOS.hit_stand_win.views
    const chips = () => frameOf(t.scene.world, t.scene.table!, t.scene.renderer.camera).draws.filter((d) => d.mesh === 'chip').flatMap((d) => d.items)
    const settle = () => { for (let i = 0; i < 80; i++) t.scene.step(0.05) }
    t.scene.snap(views.find((v) => v.phase === 'betting' && v.you!.legal.includes('bet'))!, 2, [])
    settle()
    const tray = chips().filter((i) => Math.abs(i.s! - TRAY_CHIP) < 1e-6)
    expect(tray).toHaveLength(20)
    expect(new Set(tray.map((i) => i.a![2]))).toEqual(new Set([0.55]))
    expect(t.scene.world.fx.vigLow).toBeCloseTo(1, 2)
    expect(frameOf(t.scene.world, t.scene.table!, t.scene.renderer.camera).post.vigLow).toBeCloseTo(1, 2)
    // my bet in the circle reads too, and no strip stays lit under a round in play
    t.scene.snap(views.find((v) => v.phase === 'playing')!, 2, [])
    settle()
    expect(chips().length).toBeGreaterThan(0)
    expect(new Set(chips().map((i) => i.a![2]))).toEqual(new Set([0.3]))
    expect(t.scene.world.fx.vigLow).toBeCloseTo(0, 2)
  })

  it('a first frame stamped before the loop began does not run the clock backwards', () => {
    // the browser stamps a frame with its start, which a long load leaves seconds behind performance.now()
    const t = makeTable({ seat: 2 })
    t.scene.snap(SCENARIOS.hit_stand_win.views[0]!, 2, [])
    const w = t.scene.world, lamp = { ...w.lamp }, time = w.time
    t.scene.step(-1.7)
    expect(w.time).toBe(time)
    expect(w.fx.vigLow).toBe(0)
    expect([w.lamp.x, w.lamp.z, w.lamp.i]).toEqual([lamp.x, lamp.z, lamp.i])
  })

  it("what my cards stand by my circle draws where the layout puts it, each with a soft mint light under it", () => {
    const t = makeTable({ seat: 2 })
    t.scene.snap(SCENARIOS.hit_stand_win.views[0]!, 2, [])
    const w = t.scene.world, tb = t.scene.table!, c = t.scene.layout!
    const meshes = () => frameOf(w, tb, t.scene.renderer.camera).draws.map((d) => d.mesh)
    for (const m of ['coupe', 'flagStaff', 'flagCloth0', 'blade', 'mirror'] as const) expect(meshes()).not.toContain(m)
    Object.assign(tb.objects, { coupe: 1, flag: 1, blade: 1, mirror: 1 })
    const f = frameOf(w, tb, t.scene.renderer.camera)
    for (const m of ['coupe', 'flagStaff', 'flagCloth0', 'blade', 'mirror'] as const) expect(f.draws.map((d) => d.mesh)).toContain(m)
    for (const k of ['coupe', 'flag', 'blade', 'mirror'] as const) {
      const [x, z] = c.objects[k]
      expect(f.marks!.some(([mx, mz, , kk]) => mx === x && mz === z && Math.abs(kk! - 2.26) < 1e-9), k).toBe(true)
    }
    // a flag that waves steps through its cloth's frames; at rest it keeps the first
    tb.objects.flagWave = 1
    w.time = 0.25
    expect(frameOf(w, tb, t.scene.renderer.camera).draws.map((d) => d.mesh)).toContain('flagCloth2')
    // half grown, half the light
    Object.assign(tb.objects, { coupe: 0, flag: 0, blade: 0.5, mirror: 0 })
    const half = frameOf(w, tb, t.scene.renderer.camera)
    const [bx, bz] = c.objects.blade
    expect(half.marks!.some(([mx, mz, , kk]) => mx === bx && mz === bz && Math.abs(kk! - 2.13) < 1e-9)).toBe(true)
    expect(half.draws.map((d) => d.mesh)).not.toContain('mirror')
  })
})
