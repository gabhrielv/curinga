import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PokerView } from '../../../net/protocol'
import { Q } from '../../kit/render/math'
import { touching } from '../../kit/scene/fit'
import { footprints } from './fit'
import { makeTable, SCENARIOS, type ScenarioName, type Table, WORDS } from './harness'
import { ladder, volume, type Win } from './ladder'
import { type Beat, placeOfSeat, type World } from '../../kit/scene/world'
import type { Words } from './stage'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  gsap.globalTimeline.clear()
  gsap.globalTimeline.timeScale(1)
  vi.useRealTimers()
})

const steps = (log: Beat[]) => log.map((b) => b.step)
/** The beats of each win, from its 'win' beat to the next one. */
const wins = (log: Beat[]): Beat[][] => {
  const out: Beat[][] = []
  for (const b of log) { if (b.step === 'win') out.push([]); out.at(-1)?.push(b) }
  return out
}
const lastWin = (log: Beat[]) => wins(log).at(-1) ?? []
const signature = (win: Beat[]) => win.filter((b) => b.sig).map((b) => b.step)

/** My take of a finished hand: my shares of every pot. */
const takeOf = (last: NonNullable<PokerView['last_hand']>, me: number) =>
  last.pots.reduce((t, p) => t + p.winners.reduce((u, x, i) => u + (x === me ? p.shares[i]! : 0), 0), 0)

/** A table at the moment of my win: the hand played to its showdown, every hand open. */
async function atShowdown(name: ScenarioName, o: { phone?: boolean; reduced?: boolean } = {}): Promise<{ t: Table; w: World; win: Win }> {
  const t = makeTable(o)
  const s = SCENARIOS[name]
  await t.feed(s.views.slice(0, -1))
  const view = s.views.at(-1)!
  const last = view.last_hand!
  const me = s.seat!
  const w = t.scene.world
  const opp = last.shown.filter((h) => h.seat !== me)
  const shown = t.stage.showdown(opp.map((h) => ({ place: placeOfSeat(w, h.seat), seat: h.seat, cards: h.cards })), true)
  await t.settle()
  await shown
  w.fx.zoom = 0
  const amount = takeOf(last, me)
  return {
    t, w,
    win: {
      last, seat: me, rank: last.shown.find((h) => h.seat === me)?.rank ?? null, amount, potBB: amount / view.blinds.big,
      doubled: false, knocked: [], streak: 1, before: 1000, delta: last.deltas[me] ?? 0, onRun: () => undefined,
    },
  }
}

/** Each visible card's box on screen. */
function cardBoxes(t: Table): Map<string, [number, number, number, number]> {
  const w = t.scene.world, R = t.scene.renderer
  const out = new Map<string, [number, number, number, number]>()
  for (const c of w.cards.values()) {
    if (!c.vis || c.alpha < 0.4) continue
    const pts = ([[-0.31, -0.44], [0.31, -0.44], [0.31, 0.44], [-0.31, 0.44]] as const).map(([x, z]) => {
      const v = Q.rot(c.q, [x * c.s, 0, z * c.s])
      return R.toScreen(c.p[0] + v[0], c.p[1] + v[1], c.p[2] + v[2])
    })
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
    out.set(c.key, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)])
  }
  return out
}
function overlaps(t: Table): Map<string, number> {
  const boxes = [...cardBoxes(t)]
  const out = new Map<string, number>()
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [ka, a] = boxes[i]!, [kb, b] = boxes[j]!
    const ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), oy = Math.min(a[3], b[3]) - Math.max(a[1], b[1])
    out.set(`${ka}|${kb}`, ox > 0 && oy > 0 ? ox * oy : 0)
  }
  return out
}

const SIGNATURES: [ScenarioName, string[]][] = [
  ['fold_to_me', ['pot']],
  ['showdown_high_card', ['light']],
  ['showdown_pair', ['arc']],
  ['showdown_two_pair', ['arc', 'arc']],
  ['showdown_three_of_a_kind', ['hit', 'hit', 'hit', 'leaf']],
  ['showdown_straight', ['run']],
  ['showdown_flush', ['suitBurn', 'leaf']],
  ['showdown_full_house', ['sheen', 'hit', 'leaf']],
  ['showdown_four_of_a_kind', ['sheen', 'hit', 'leaf']],
  ['showdown_straight_flush', ['dark', 'spot', 'run', 'run', 'leafRain']],
  ['showdown_five_of_a_kind', ['dark', 'spot', 'run', 'run', 'leafRain']],
]

describe('the ladder of my wins', () => {
  it('each hand plays its signature and lights only the cards of the hand', async () => {
    for (const [name, sig] of SIGNATURES) {
      const t = makeTable()
      const s = SCENARIOS[name]
      await t.feed(s.views)
      const win = lastWin(t.ladderLog)
      expect(signature(win), name).toEqual(sig)
      const best = s.views.at(-1)!.last_hand!.shown.find((h) => h.seat === s.seat)?.best ?? []
      expect([...(win.find((b) => b.step === 'lit')?.cards ?? [])].sort(), name).toEqual([...best].sort())
      t.ctl.dispose()
    }
    // the light runs along a straight in order; the wild runs as the card it stands for
    const st = makeTable()
    await st.feed(SCENARIOS.showdown_straight.views)
    expect(lastWin(st.ladderLog).find((b) => b.step === 'run')!.cards).toEqual(['5C', '6D', '7H', '8S', '9D'])
    // and so does a Coringa+'s second one
    const two = makeTable()
    const views = JSON.parse(JSON.stringify(SCENARIOS.showdown_straight.views).replaceAll('"6D"', '"AC"')) as typeof SCENARIOS.showdown_straight.views
    const { last_hand: last, recent_hands: recent } = views.at(-1)!
    for (const hand of [last!, recent.at(-1)!]) Object.assign(hand.shown.find((h) => h.seat === SCENARIOS.showdown_straight.seat)!, { wild2: 'AC', wild2_as: '6D' })
    await two.feed(views)
    expect(lastWin(two.ladderLog).find((b) => b.step === 'run')!.cards).toEqual(['5C', 'AC', '7H', '8S', '9D'])
    const sf = makeTable()
    await sf.feed(SCENARIOS.showdown_straight_flush.views)
    expect(lastWin(sf.ladderLog).filter((b) => b.step === 'run').map((b) => b.cards)).toEqual([['5H', '6H', '7H', '8H', '9H'], ['5H', '6H', '7H', '8H', '9H']])
    const five = makeTable()
    await five.feed(SCENARIOS.showdown_five_of_a_kind.views)
    expect(lastWin(five.ladderLog).find((b) => b.step === 'run')!.cards).toContain('5D')
  })

  it('no card passes over another while the hand lights up', async () => {
    for (const phone of [false, true]) {
      for (const [name] of SIGNATURES.filter(([n]) => n.startsWith('showdown'))) {
        const { t, win } = await atShowdown(name, { phone })
        const tl = ladder(t.stage, win)
        tl.pause()
        const start = overlaps(t)
        for (let i = 1; i <= 20; i++) {
          tl.progress(i / 20)
          for (const [pair, area] of overlaps(t)) expect(area, `${name}${phone ? ' (phone)' : ''} ${pair} at ${i}/20`).toBeLessThanOrEqual((start.get(pair) ?? 0) + 1)
        }
        t.ctl.dispose()
      }
    }
  })

  it('the pot runs first, then the balance counts up, then the hand\'s name lands where the pot stood', async () => {
    const t = makeTable()
    await t.feed(SCENARIOS.showdown_pair.views)
    const order = steps(lastWin(t.ladderLog))
    expect(order.indexOf('fountain')).toBeGreaterThan(order.indexOf('arc'))
    expect(order.indexOf('balance')).toBeGreaterThan(order.indexOf('fountain'))
    expect(order.indexOf('name')).toBeGreaterThan(order.indexOf('balance'))
    const name = lastWin(t.ladderLog).find((b) => b.step === 'name')!
    expect(name.text).toBe('pair')
    const [px, pz] = t.scene.world.fixed.pot
    expect(Math.hypot(name.at![0] - px, name.at![2] - pz)).toBeLessThan(0.8)
    // my take counts up on my balance; on the desktop its "+N" lands on the felt
    const [from, to] = t.balances.at(-1)!
    expect(to - from).toBe(40)
    expect(lastWin(t.ladderLog).find((b) => b.step === 'plus')?.text).toBe('+40')
    expect(t.scene.world.fx.zoom).toBe(0)
    // on the phone the "+N" rides with the balance: nothing on the felt
    const p = makeTable({ phone: true })
    await p.feed(SCENARIOS.showdown_pair.views)
    expect(steps(lastWin(p.ladderLog))).not.toContain('plus')
    expect(p.balances.at(-1)![1] - p.balances.at(-1)![0]).toBe(40)
  })

  it('my win plays in full even when the next hand asks me at once; then the deal lands', async () => {
    // the 1.5 s cap on my turn cuts the others' staging, not the end of a hand I played to the end
    const t = makeTable()
    const views = SCENARIOS.knockout_doubled.views
    await t.feed(views.slice(0, -1))
    const last = views.at(-1)!
    expect(last.to_act).toBe(last.you!.seat)
    t.ctl.apply(last, {})
    for (let i = 0; i < 10; i++) await Promise.resolve()
    vi.advanceTimersByTime(1600)
    for (let i = 0; i < 10; i++) await Promise.resolve()
    expect(t.scene.world.instant).toBe(false)
    expect(t.ctl.busy).toBe(true)
    await t.settle()
    expect(steps(lastWin(t.ladderLog))).toEqual(expect.arrayContaining(['fountain', 'name', 'doubled', 'knocked']))
    expect(t.ctl.myDecision).toBe(true)
  })

  it('the words of my win and of my defeat land on free felt', async () => {
    // played in time, 50 ms a step: GSAP's clock, the world and the timers move together
    // the knockout also with the longest words it says: the dev player's long name, at full length
    const long: Partial<Words> = { knocked: () => 'Eliminou Maria Eduarda Albuquerque', doubled: 'Dobrou!' }
    const cases: [ScenarioName, boolean, Partial<Words>?][] = [
      ['knockout_doubled', false], ['knockout_doubled', true], ['knockout_doubled', false, long], ['knockout_doubled', true, long],
      ['showdown_flush', false], ['showdown_straight_flush', true],
      ['match_won', false], ['match_won', true], ['match_lost', false], ['match_lost', true], ['fold_to_me', false],
    ]
    for (const [name, phone, words] of cases) {
      const t = makeTable({ phone, ...(words ? { words } : {}) })
      const views = SCENARIOS[name].views
      await t.feed(views.slice(0, -1))
      t.ctl.apply(views.at(-1)!, {})
      let now = gsap.globalTimeline.time()
      const seen = new Set<string>()
      let named = false
      for (let i = 0; i < 400 && (t.ctl.busy || t.scene.world.stamps.length); i++) {
        now += 0.05
        gsap.updateRoot(now)
        t.scene.step(0.05)
        t.scene.render() // as the table's loop does: the frame moves the camera with the zoom and the punch
        vi.advanceTimersByTime(50)
        for (let k = 0; k < 10; k++) await Promise.resolve()
        const letters = new Set([...WORDS.victory])
        for (const hit of touching(footprints(t.scene.world, t.scene.world.camBase.scale))) if (hit.includes('word') && ![...hit.matchAll(/word:([^\]]+)\]/g)].some((m) => letters.has(m[1]!))) seen.add(hit)
        // the hand's name drops where the pot stood only once the last chip has left it
        if (!named && t.ladderLog.some((b) => b.step === 'name')) { named = true; expect(t.scene.world.piles.pot.shown, `${name} pot under the name`).toBe(0) }
      }
      expect([...seen], `${name}${phone ? ' (phone)' : ''}${words ? ' (long words)' : ''}`).toEqual([])
      t.ctl.dispose()
    }
  }, 60_000)

  it('the volume grows with the pot in big blinds', async () => {
    expect(volume(1)).toBeLessThan(volume(10))
    expect(volume(10)).toBeLessThan(volume(100))
    expect(volume(100)).toBeLessThanOrEqual(1)
    expect(volume(0)).toBeGreaterThanOrEqual(0)
    const flown = async (potBB: number) => {
      const { t, w, win } = await atShowdown('showdown_flush')
      ladder(t.stage, { ...win, potBB }).progress(1)
      return { chips: w.flyers.length, leaf: w.leaves.length }
    }
    const small = await flown(2), big = await flown(100)
    expect(big.chips).toBeGreaterThan(small.chips)
    expect(big.leaf).toBeGreaterThan(small.leaf)
  })

  it('a win with none of its cards on screen still finishes', async () => {
    for (const name of ['showdown_pair', 'showdown_straight_flush', 'showdown_flush'] as ScenarioName[]) {
      const { t, w, win } = await atShowdown(name)
      for (const c of w.cards.values()) c.vis = false
      const tl = ladder(t.stage, win)
      tl.pause()
      for (let i = 1; i <= 20; i++) {
        expect(() => tl.progress(i / 20)).not.toThrow()
        expect((w.fx.spot ?? [0, 0, 0]).every(Number.isFinite), `${name} spotlight at ${i}/20`).toBe(true)
      }
      expect(steps(lastWin(t.ladderLog))).toContain('name')
    }
  })

  it('doubling, a knockout and a streak add their layers', async () => {
    const t = makeTable()
    await t.feed(SCENARIOS.knockout_doubled.views)
    const win = lastWin(t.ladderLog)
    expect(win.find((b) => b.step === 'doubled')?.text).toBe('Doubled!')
    expect(win.find((b) => b.step === 'knocked')?.text).toBe('knocked 2')
    // a first win plays no streak
    const first = makeTable()
    await first.feed(SCENARIOS.showdown_pair.views)
    expect(steps(lastWin(first.ladderLog))).not.toContain('streak')
    expect(first.ctl.streak).toBe(1)
    // showdown_five_of_a_kind opens on hand 3 with hand 2 won (its recent hands say so): hand 3 makes two in a row
    const s = makeTable()
    await s.feed(SCENARIOS.showdown_five_of_a_kind.views)
    expect(wins(s.ladderLog)).toHaveLength(1)
    expect(lastWin(s.ladderLog).find((b) => b.step === 'streak')?.text).toBe('2')
    expect(s.ctl.streak).toBe(2)
    // from the 2nd win in a row: more leaf and the camera leaning in
    const layer = async (streak: number) => {
      const { t: d, w, win: base } = await atShowdown('showdown_pair')
      const tl = ladder(d.stage, { ...base, streak })
      tl.pause()
      let zoom = 0
      for (let i = 1; i <= 40; i++) { tl.progress(i / 40); zoom = Math.max(zoom, w.fx.zoom) }
      return { zoom, leaf: w.leaves.length }
    }
    const one = await layer(1), two = await layer(2)
    expect(one.zoom).toBe(0)
    expect(two.zoom).toBeGreaterThan(0)
    expect(two.leaf).toBeGreaterThan(one.leaf)
  })

  it('gold leaf never rests on a card and leaves at the felt\'s edge or in front of a plate', async () => {
    for (const phone of [false, true]) {
      for (const name of ['showdown_full_house', 'showdown_straight_flush'] as ScenarioName[]) {
        const { t, w, win } = await atShowdown(name, { phone })
        ladder(t.stage, win).progress(1)
        const S = Math.sin((w.elev * Math.PI) / 180), cotan = Math.cos((w.elev * Math.PI) / 180) / S
        // a card's face on the felt, and the felt a plate stands in front of on screen
        const onCard = (x: number, z: number) => [...w.cards.values()].some((c) => c.vis && c.alpha > 0.4 && Math.abs(x - c.p[0]) < 0.31 * c.s && Math.abs(z - c.p[2]) < 0.44 * c.s)
        const overPlate = (x: number, zs: number) => w.geo.some((g, i) => w.signs[i] && Math.abs(x - g.sign[0]) < 0.9 && zs > g.sign[1] - 0.25 && zs < g.sign[1] + 1.1 / S)
        const off = new Map<object, number>()
        let most = 0
        for (let f = 0; f < 60 * 12 && w.leaves.length; f++) {
          t.scene.step(1 / 60)
          most = Math.max(most, w.leaves.length)
          for (const l of w.leaves) {
            if (l.age < 0) continue
            // resting on a card: it fades as it lands
            if (l.landed && onCard(l.p[0], l.p[2])) expect(l.fadeAt, `${name} leaf on a card`).not.toBeNull()
            // off the felt on screen, or over a plate: gone within a moment
            const zs = l.p[2] + l.p[1] * cotan
            const out = Math.pow(Math.abs(l.p[0] / w.A), w.exp) + Math.pow(Math.abs(zs / w.B), w.exp) > 0.95 || (!l.high && overPlate(l.p[0], zs))
            if (out && l.age > 0.2) off.set(l, (off.get(l) ?? 0) + 1 / 60)
            expect(off.get(l) ?? 0, `${name}${phone ? ' (phone)' : ''} leaf off the felt`).toBeLessThan(0.4)
          }
        }
        expect(most).toBeGreaterThan(0)
      }
    }
  })

  it('the victory and the defeat end the match on the table', async () => {
    const t = makeTable()
    await t.feed(SCENARIOS.match_won.views)
    const log = t.ladderLog
    const v = log.slice(log.findIndex((b) => b.step === 'victory'))
    expect(steps(v)).toEqual(expect.arrayContaining(['spot', 'gong', 'leafRain']))
    expect(v.filter((b) => b.step === 'letter').map((b) => b.text).join('')).toBe('Victory')
    const w = t.scene.world
    expect([w.discs.dealer.vis, w.discs.sb.vis, w.discs.bb.vis, w.hg.vis]).toEqual([0, 0, 0, 0])
    expect(w.fx.spotK).toBeGreaterThan(0)
    expect(steps(log).lastIndexOf('staging false')).toBeGreaterThan(steps(log).lastIndexOf('letter'))

    // knocked out third while two play on: the lamp cools, the colour drains, then both come back
    const l = makeTable()
    await l.feed(SCENARIOS.match_lost.views)
    const d = l.ladderLog.slice(l.ladderLog.findIndex((b) => b.step === 'defeat'))
    expect(d[0]!.text).toBe('out 3')
    expect(steps(d)).toEqual(expect.arrayContaining(['cool', 'drain', 'warm']))
    expect(steps(l.ladderLog).lastIndexOf('staging false')).toBeGreaterThan(steps(l.ladderLog).indexOf('defeat'))
    expect(l.scene.world.fx.sat).toBe(1)
    // knocked out at the end of the match: the room stays cold
    const views = SCENARIOS.match_lost.views
    const over = structuredClone(views.at(-1)!)
    over.phase = 'over'
    const e = makeTable()
    await e.feed([...views.slice(0, -1), over])
    expect(steps(e.ladderLog)).not.toContain('warm')
    expect(e.scene.world.fx.sat).toBeLessThan(1)
    expect(e.scene.world.lamp.tcol[2]).toBeGreaterThan(e.scene.world.lamp.tcol[0])
  })

  it('reduced motion skips the fountain, the leaf and the zoom but still says the result', async () => {
    const t = makeTable({ reduced: true })
    await t.feed(SCENARIOS.showdown_flush.views)
    const win = steps(lastWin(t.ladderLog))
    for (const skipped of ['fountain', 'leaf', 'leafRain']) expect(win).not.toContain(skipped)
    expect(win).toContain('name')
    const w = t.scene.world
    expect([w.leaves.length, w.flyers.length, w.fx.zoom]).toEqual([0, 0, 0])
    expect(t.balances.at(-1)![1] - t.balances.at(-1)![0]).toBe(40)
    expect(t.live.some((l) => l.includes('"kind":"won"'))).toBe(true)
  })
})

describe('the Degrau on my ladder', () => {
  it('my win\'s brass name is the stepped hand while the step holds, the real one once it sank', async () => {
    const { t, win } = await atShowdown('step_held_win')
    const mine = win.last.shown.find((h) => h.seat === win.seat)!
    expect([mine.rank, mine.stepped_rank, mine.step_sank]).toEqual(['pair', 'two_pair', false])
    ladder(t.stage, win).progress(1)
    expect(lastWin(t.ladderLog).find((b) => b.step === 'name')?.text).toBe('two_pair')
    // the same hand with its step sunk names the pair (its cards light as a pair either way)
    const sunk = { ...win, last: { ...win.last, shown: win.last.shown.map((h) => (h.seat === win.seat ? { ...h, step_sank: true } : h)) } }
    ladder(t.stage, sunk).progress(1)
    const again = lastWin(t.ladderLog)
    expect(again.find((b) => b.step === 'name')?.text).toBe('pair')
    expect(signature(again)).toContain('arc')
  })
})
