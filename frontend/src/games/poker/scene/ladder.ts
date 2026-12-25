/** My win on the table (spec F2 §7.6, DESIGN.md §6 "A escada"), from the approved mockup's ladder.
 * The hand gives the signature, the pot the volume. The winning cards light up where they lie (they
 * rise a little and turn gold one by one, the rest steps into the dark; nothing passes over anything),
 * the hand signs itself with light and matter, then the pot bursts into a fountain of chips that runs
 * to me while my balance counts up, the hand's name lands in brass where the pot stood, the "+N" on
 * the free felt, and the layers come on top: a streak, my stack doubled, a knockout. Nothing here
 * decides a rule: the rank, the five cards (`best`) and what the wild stands for come from the server. */

import gsap from 'gsap'
import type { HandRank, LastHand, ShownHand } from '../../../net/protocol'
import { sample, sound } from '../../kit/audio'
import { clamp, type Vec2, type Vec3 } from '../../kit/render/math'
import { arcTrail, burst, flyChips, hitstop, leafBurst, leafRain, leafShower, shake, wave } from '../../kit/scene/effects'
import { freeSpot } from './fit'
import type { Stage } from './stage'
import type { Beat, CardObj, StampObj } from '../../kit/scene/world'

export interface Win {
  last: LastHand
  /** My seat. */
  seat: number
  /** My hand at the showdown (null: everyone else folded). */
  rank: HandRank | null
  /** What came to me (my shares of every pot), and that in big blinds. */
  amount: number
  potBB: number
  doubled: boolean
  /** The seats this pot knocked out. */
  knocked: number[]
  /** Hands won in a row, this one included. */
  streak: number
  before: number
  delta: number
  /** The pot reaches me: my balance counts up over this many seconds. */
  onRun(seconds: number): void
}

/** How loud a win is, 0 for a pot of one big blind to 1 from 200 (the mockup's scale). */
export function volume(potBB: number): number {
  return (clamp(potBB, 1, 200) - 1) / 199
}

const RANKS = '23456789TJQKA'
const SUIT: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' }
const ORDER: HandRank[] = ['high_card', 'pair', 'two_pair', 'three_of_a_kind', 'straight', 'flush', 'full_house', 'four_of_a_kind', 'straight_flush', 'five_of_a_kind']

/** The hand a shown hand counts as: the Degrau's stepped hand while its step holds, else the real one. */
export function handName(h: Pick<ShownHand, 'rank' | 'stepped_rank' | 'step_sank'>): HandRank {
  return h.stepped_rank && !h.step_sank ? h.stepped_rank : h.rank
}

export function ladder(st: Stage, h: Win): gsap.core.Timeline {
  const w = st.w
  const log = (b: Beat) => { w.trace?.push(b) }
  const vol = 1 + 199 * volume(h.potBB)
  const nChips = Math.round(clamp(8 + vol * 0.5, 8, 42))
  const camScale = st.scene.renderer.camera.scale
  const potAt: Vec3 = [w.fixed.pot[0], 0.2, w.fixed.pot[1]]
  const tl = st.track(gsap.timeline())
  tl.call(() => { log({ step: 'win', ...(h.rank ? { text: h.rank } : {}) }); w.lamp.ti = 1.08 }, undefined, 0)

  // the "+N" of my take: on the free felt right of the table (desktop); on the phone it rides with the balance
  const plus = (size: number) => {
    if (w.phone) return
    const text = st.words.plus(st.format(h.amount))
    const { hw, hh } = st.wordHalf(text, size)
    const sp = freeSpot(w, camScale, [[2.8, 0.05], [2.6, -0.15], [0.75, 1.35]], hw, hh, 0.3, null, true)
    const at: Vec3 = [sp.at[0], 0.3, sp.at[1]]
    st.stamp(text, { at, size: size * sp.scale, hold: 1.0 })
    log({ step: 'plus', text, at })
  }

  let t = 0
  // the ladder ends once its last word has left the felt, so the next hand never deals over a word
  let wordsEnd = 0
  const word = (at: number, hold: number) => { wordsEnd = Math.max(wordsEnd, at + 0.22 + hold + 0.35) }
  let cards: CardObj[] = []
  let homes: { p: Vec3; q: CardObj['q']; s: number; light: number }[] = []
  let rest: CardObj[] = []
  let restLight: number[] = []
  const cat = h.rank === null ? -1 : ORDER.indexOf(h.rank)

  if (h.rank === null) {
    // no showdown: the pot flies to me
    tl.call(() => { log({ step: 'pot', sig: true }); sample('chips-handle', 0.6); burst(w, potAt, 14, 'spark') }, undefined, 0)
    tl.call(() => {
      void flyChips(w, { kind: 'pot', place: 0 }, { kind: 'stack', place: 0 }, h.amount, { max: nChips, arc: 1.1, stagger: 0.024, spread: 1.9, spinK: 1.6 })
      h.onRun(1.0)
    }, undefined, 0.05)
    tl.call(() => plus(0.7), undefined, 0.5)
    if (!w.phone) word(0.5, 1.0)
    t = 1.4
  } else {
    const mine = h.last.shown.find((s) => s.seat === h.seat)
    // my wilds, and what each stands for
    const wilds = new Map([[mine?.wild, mine?.wild_as], [mine?.wild2, mine?.wild2_as]].flatMap(([code, as]) => (code ? [[code, as ?? code] as const] : [])))
    const isWild = (c: CardObj) => c.code !== null && wilds.has(c.code)
    // what a card counts as: a wild as the card it stands for
    const eff = (c: CardObj) => (c.code === null ? '' : wilds.get(c.code) ?? c.code)
    const rankOf = (c: CardObj) => RANKS.indexOf(eff(c)[0] ?? '')
    const mineOrBoard = (c: CardObj) => c.vis && c.code !== null && (c.key.startsWith('b') || c.key.startsWith(`s${h.seat}:`))
    const table = [...w.cards.values()].filter(mineOrBoard)
    cards = (mine?.best ?? []).map((code) => table.find((c) => c.code === code)).filter((c): c is CardObj => c !== undefined)
    if (!cards.length) cards = table.filter((c) => c.key.startsWith(`s${h.seat}:`))
    // a straight reads in order (the wheel starts at the ace); five of a kind left to right
    if (cat === 4 || cat === 8) {
      const wheel = cards.some((c) => eff(c)[0] === 'A') && cards.some((c) => eff(c)[0] === '2') && !cards.some((c) => eff(c)[0] === 'K')
      cards.sort((a, b) => (wheel && eff(a)[0] === 'A' ? -1 : rankOf(a)) - (wheel && eff(b)[0] === 'A' ? -1 : rankOf(b)))
    } else if (cat === 9) cards.sort((a, b) => a.p[0] - b.p[0])
    // the cards that pair up, biggest group first, the higher rank on a tie
    const groups = (): CardObj[][] => {
      const by = new Map<string, CardObj[]>()
      for (const c of cards) { const r = eff(c)[0] ?? ''; by.set(r, [...(by.get(r) ?? []), c]) }
      return [...by.values()].sort((a, b) => b.length - a.length || rankOf(b[0]!) - rankOf(a[0]!))
    }
    const n = cards.length
    homes = cards.map((c) => ({ p: [...c.p] as Vec3, q: [...c.q] as CardObj['q'], s: c.s, light: c.light }))
    rest = table.filter((c) => !cards.includes(c))
    restLight = rest.map((c) => c.light)
    const lit = cards.map((c) => c.code!)
    tl.call(() => {
      log({ step: 'lit', cards: lit })
      // the words already on the table leave the stage to my win
      for (const s of w.stamps) if (!s.flat) gsap.to(s, { alpha: 0, duration: 0.3 })
    }, undefined, 0)
    tl.to(rest, { light: -0.6, duration: 0.4 }, 0)
    // the made cards rise where they are, each in turn, and light up
    cards.forEach((c, j) => {
      const home = homes[j]!
      tl.add(st.moveCard(c, { p: [home.p[0], home.p[1] + (w.phone ? 0.05 : 0.13), home.p[2]], q: home.q, s: home.s * (w.phone ? 1.02 : 1.05) }, { dur: 0.3, arc: 0, ease: 'back.out(2)', onStart: () => sound('tick', j) }), 0.2 + j * 0.07)
      tl.to(c, { gold: 0.9, light: home.light + 0.25, duration: 0.25 }, 0.25 + j * 0.07)
    })
    t = 0.3 + n * 0.07 + 0.25
    const cardAt = (j: number) => cards[clamp(j, 0, cards.length - 1)]
    const top = (c: CardObj, y = 0.1): Vec3 => [c.p[0], c.p[1] + y, c.p[2]]
    const at = (j: number): Vec3 => { const c = cardAt(j); return c ? top(c) : [potAt[0], 0.3, potAt[2]] }
    // a card's far edge: light that runs from there arcs over the green felt, not over the white face
    const edge = (c: CardObj): Vec3 => [c.p[0], c.p[1] + 0.05, c.p[2] + 0.46 * c.s]
    const sheen = (c: CardObj | undefined, k = 1) => {
      if (!c) return
      const base = c.light
      st.track(gsap.timeline().to(c, { light: base + 0.9 * k, duration: 0.07 }).to(c, { light: base, duration: 0.45, ease: 'power2.out' }))
      burst(w, [c.p[0], c.p[1] + 0.08, c.p[2] + 0.4 * c.s], Math.round(5 + 5 * k), 'glint', { sp0: 0.2, sp1: 0.9 })
    }
    const shower = (count: number) => { if (w.reduced) return; log({ step: 'leaf', sig: true }); leafShower(w, count); sound('leaf') }
    const run = (pass: number, t0: number, gap: number, k: number) => {
      tl.call(() => log({ step: 'run', sig: true, cards: cards.map((c) => c.code!) }), undefined, t0)
      cards.forEach((c, j) => {
        const tt = t0 + j * gap
        if (j) tl.call(() => { arcTrail(w, edge(cards[j - 1]!), edge(c), 0.35 + 0.1 * (1 - pass), gap * 0.9, undefined, 1.5) }, undefined, tt - gap * 0.9)
        tl.call(() => { sound('ping', j + pass * 2); c.gold = k; sheen(c, k) }, undefined, tt)
      })
    }

    if (cat === 0) {
      // high card: the card catches the light
      const high = [...cards].sort((a, b) => rankOf(b) - rankOf(a))[0]
      tl.call(() => { log({ step: 'light', sig: true }); sound('clack', 0.6); if (high) { burst(w, top(high), 10, 'glint', { sp0: 0.2, sp1: 1.0 }); sheen(high, 0.8) } }, undefined, t)
      t += 0.7
    } else if (cat === 1 || cat === 2) {
      // a pair: an arc of gold runs from one card to its twin over the felt; two pairs, two arcs, the second stronger
      groups().filter((g) => g.length >= 2).slice(0, cat).forEach((g, j) => {
        const [a, b] = [g[0]!, g[1]!]
        tl.call(() => {
          log({ step: 'arc', sig: true, cards: [a.code!, b.code!] })
          const A = edge(a), B = edge(b), d = Math.hypot(A[0] - B[0], A[2] - B[2])
          arcTrail(w, A, B, clamp(d * 0.45, 1.0, 2.2), 0.55, undefined, 2)
          sound('whoosh', 0.4, 600, 2200, 0.1)
        }, undefined, t)
        tl.call(() => { sound('clack', 1 + j * 0.5); shake(w, 0.12 + j * 0.1); burst(w, top(a), 10 + j * 6, 'glint', { sp0: 0.2, sp1: 1.0 }); burst(w, top(b), 12 + j * 8, 'spark', { sp0: 0.5, sp1: 1.8 }) }, undefined, t + 0.45)
        t += 0.7
      })
    } else if (cat === 3) {
      // trips: three blows, each card catches the light, then gold leaf
      ;(groups()[0] ?? []).slice(0, 3).forEach((c, j) => tl.call(() => { log({ step: 'hit', sig: true }); sound('thud', j + 1); shake(w, 0.1 + j * 0.08); c.gold = 1; sheen(c, 0.9) }, undefined, t + j * 0.22))
      t += 0.8
      tl.call(() => shower(Math.round(26 + vol * 0.6)), undefined, t - 0.15)
    } else if (cat === 4) {
      // a straight: light runs along the five in order, a rising note on each, like marquee bulbs
      run(0, t, 0.18, 1.15)
      t += n * 0.18 + 0.35
      tl.call(() => sound('chord'), undefined, t - 0.2)
    } else if (cat === 5) {
      // a flush: the five light in turn, then the suit burns into the felt
      cards.forEach((c, j) => {
        tl.call(() => { sound('ping', j); c.gold = 1.1 }, undefined, t + j * 0.1)
        tl.to(c, { light: homes[j]!.light + 0.7, duration: 0.08 }, t + j * 0.1)
        tl.to(c, { light: homes[j]!.light + 0.25, duration: 0.35 }, t + j * 0.1 + 0.12)
      })
      const suit = (cards.find((c) => !isWild(c)) ?? cards[0])
      tl.call(() => { log({ step: 'suitBurn', sig: true }); suitBurn(st, suit ? eff(suit)[1] ?? 'S' : 'S'); sound('flame', 1.4) }, undefined, t + 0.55)
      t += 1.7
      tl.call(() => { sound('chord'); shower(Math.round(36 + vol)) }, undefined, t - 0.6)
    } else if (cat === 6 || cat === 7) {
      // a full house or quads: the cards catch the light one by one, the blow, gold leaf
      const order = cat === 6 ? groups().flat() : cards
      tl.call(() => log({ step: 'sheen', sig: true }), undefined, t)
      order.forEach((c, j) => {
        const tt = t + (cat === 6 ? (j < 3 ? j * 0.12 : 0.55 + (j - 3) * 0.12) : j * 0.18)
        tl.call(() => {
          sheen(c, cat === 6 ? 1 : 1.1)
          c.gold = 1.1
          if (cat === 6) sound('ping', j < 3 ? j : j + 1)
          else { sound('thud', 2 + j); shake(w, 0.16 + j * 0.08); burst(w, top(c), 8, 'spark', { sp0: 0.4, sp1: 1.4 }) }
        }, undefined, tt)
      })
      t += cat === 6 ? 1.05 : 0.85
      tl.call(() => {
        log({ step: 'hit', sig: true })
        if (cat === 6) { sound('fanfare'); shake(w, 0.25) } else { sound('boom', 0.6); wave(w, at(1), (x, y, z) => st.scene.renderer.toScreen(x, y, z), 1.2); hitstop(w, 90) }
        shower(Math.round((cat === 6 ? 60 : 70) + vol * (cat === 6 ? 1.1 : 1)))
      }, undefined, t)
      t += cat === 6 ? 0.9 : 1.0
    } else {
      // straight flush, royal, five of a kind: the room goes dark, a spotlight on the hand, light runs twice, gold leaf falls
      tl.call(() => log({ step: 'dark', sig: true }), undefined, t)
      tl.to(w.fx, { dim: 0.42, duration: 0.6 }, t)
      tl.call(() => {
        log({ step: 'spot', sig: true })
        sound('gong')
        const xs = cards.length ? cards.map((c) => c.p[0]) : [potAt[0]], zs = cards.length ? cards.map((c) => c.p[2]) : [potAt[2]]
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2
        w.fx.spot = [cx, cz, Math.max(1.6, Math.hypot(Math.max(...xs) - cx, Math.max(...zs) - cz) + 0.9)]
        w.fx.spotK = 0
      }, undefined, t)
      tl.to(w.fx, { spotK: 0.7, duration: 0.6 }, t + 0.01)
      for (let pass = 0; pass < 2; pass++) run(pass, t + 0.6 + pass * (n * 0.12 + 0.3), 0.12, 1.2)
      t += 0.6 + 2 * (n * 0.12 + 0.3)
      tl.call(() => {
        sound('fanfare'); sound('boom', 0.7); shake(w, 0.5); wave(w, at(2), (x, y, z) => st.scene.renderer.toScreen(x, y, z), 1.3)
        if (!w.reduced) { log({ step: 'leafRain', sig: true }); leafRain(w, 140, 2.4); leafShower(w, 100) }
        if (cat === 9 && wilds.size) burst(w, at(2), 50, 'mint', { sp1: 2.4 })
      }, undefined, t)
      t += 0.8
    }

    // the pot runs first: it bursts into a fountain of chips that rains onto my pile while my balance counts up
    const nF = Math.round(clamp(nChips * 1.4, 16, 60))
    tl.call(() => {
      if (!w.reduced) {
        log({ step: 'fountain' })
        sample('chips-handle', 0.6)
        sample('chips-collide', 0.5)
        burst(w, [potAt[0], 0.3, potAt[2]], 16 + Math.round(vol / 6), 'spark', { sp0: 1, sp1: 3.2 })
        shake(w, 0.18 + Math.min(0.3, vol / 300))
      }
      void flyChips(w, { kind: 'pot', place: 0 }, { kind: 'stack', place: 0 }, h.amount, { max: nF, minN: nF, arc: w.phone ? 1.2 + Math.min(0.6, vol / 160) : 0.45, stagger: 0.018, spread: w.phone ? 2.0 : 1.6, spinK: 1.9, sparks: true })
      h.onRun(1.1 + Math.min(1.2, vol / 80))
    }, undefined, t)
    // the name waits until the last chip has left the pot (on the phone the chips cross the band where it lands)
    t += Math.max(w.phone ? 1.5 : 0.75, nF * 0.018 + 0.25)
    // then the hand's name lands in brass where the pot stood (the felt the pot left counts as free)
    const nameSize = (cat >= 8 ? 1.4 : cat >= 5 ? 1.25 : cat >= 3 ? 1.12 : 1.0) * (w.phone ? 0.78 : 0.7)
    // a Degrau that held names the stepped hand; one that sank, the real one (its cards light as they are)
    const shown = h.last.shown.find((x) => x.seat === h.seat)
    const name = st.words.hand(shown ? handName(shown) : h.rank)
    tl.call(() => {
      const { hw, hh } = st.wordHalf(name, nameSize)
      const cands: Vec2[] = w.phone ? [[0, -0.45], [0, -0.75], [0, -1.62]] : [[-0.35, -0.8], [0.3, -0.8], [-0.35, -0.9]]
      const sp = freeSpot(w, camScale, cands, hw, hh, 0.3, null, true, true)
      const nat: Vec3 = [sp.at[0], 0.3, sp.at[1]]
      st.stamp(name, { at: nat, size: nameSize * sp.scale, hold: 1.8, wave: cat >= 4, cere: cat >= 8 })
      log({ step: 'name', text: name, at: nat })
    }, undefined, t)
    word(t, 1.8)
    t += 0.4
    tl.call(() => plus(0.75 + Math.min(0.4, vol / 200)), undefined, t + 0.45)
    if (!w.phone) word(t + 0.45, 1.0)
    t += 0.9
  }

  // the layers: a streak (a climbing arpeggio, more gold, the camera leaning in), my stack doubled, a knockout
  if (h.streak >= 2 && !w.reduced) {
    const k = Math.min(h.streak, 6)
    tl.call(() => { log({ step: 'streak', text: String(h.streak) }); sound('streak', k); leafShower(w, 30 + k * 25); shake(w, 0.12 + k * 0.04) }, undefined, t)
    tl.to(w.fx, { zoom: 0.02 + k * 0.008, duration: 0.3, ease: 'power2.out' }, t)
    tl.to(w.fx, { zoom: 0, duration: 0.8, ease: 'power2.inOut' }, t + 0.3)
    t += 0.5
  }
  const g0 = w.geo[0]
  if (h.doubled && g0) {
    tl.call(() => {
      const text = st.words.doubled
      const { hw, hh } = st.wordHalf(text, 0.8)
      const sp = freeSpot(w, camScale, [[g0.stack[0] + 0.4, g0.stack[1] + 1.4], [g0.stack[0] + 0.4, g0.stack[1] + 1.0], [0.9, g0.stack[1] + 1.4]], hw, hh, 0.6)
      st.stamp(text, { at: [sp.at[0], 0.6, sp.at[1]], size: 0.8 * sp.scale, rot: -0.1, hold: 1.1, wave: true })
      leafBurst(w, [g0.stack[0], 0.4, g0.stack[1]], 50)
      sound('fanfare')
      log({ step: 'doubled', text })
    }, undefined, t)
    word(t, 1.1)
    t += 1.1
  }
  if (h.knocked.length) {
    tl.call(() => {
      const text = st.words.knocked(h.knocked)
      const size = w.phone ? 0.5 : 0.62
      const { hw, hh } = st.wordHalf(text, size)
      const sp = freeSpot(w, camScale, [[0, w.fixed.pot[1] + 0.9], [0, w.fixed.pot[1] + 0.6], [0, w.fixed.pot[1] - 0.5]], hw, hh, 0.6)
      st.stamp(text, { at: [sp.at[0], 0.6, sp.at[1]], size: size * sp.scale, hold: 1.4 })
      sound('gong')
      log({ step: 'knocked', text })
    }, undefined, t)
    word(t, 1.4)
    t += 1.3
  }

  // everything settles back where it was
  tl.to({}, { duration: 0.4 }, t)
  cards.forEach((c, j) => {
    const home = homes[j]!
    tl.add(st.moveCard(c, { p: home.p, q: home.q, s: home.s }, { dur: 0.35, arc: 0, ease: 'power2.inOut' }), t + 0.2)
    tl.to(c, { gold: 0, light: home.light, duration: 0.5 }, t + 0.2)
  })
  rest.forEach((c, j) => tl.to(c, { light: restLight[j]!, duration: 0.4 }, t + 0.3))
  if (cat >= 8) {
    tl.to(w.fx, { dim: 0, spotK: 0, duration: 0.8 }, t + 0.3)
    tl.call(() => { w.fx.spot = null }, undefined, t + 1.2)
  }
  tl.call(() => { w.lamp.ti = 1 }, undefined, t + 0.3)
  tl.to({}, { duration: 0.01 }, Math.max(t + 0.75, wordsEnd))
  return tl
}

/** The flush's suit, scorched into the felt (only its rim glows like an ember) and cooling. */
function suitBurn(st: Stage, suit: string): void {
  const w = st.w
  const tex = st.scene.renderer.stampTexture(SUIT[suit] ?? '♠')
  const [, bz] = w.fixed.board(2)
  const x = w.phone ? 0 : -1.75, z = w.phone ? -1.4 : bz - 1.1
  const s: StampObj = { text: 'suit', stamp: tex, p: [x, 0.012, z], y0: 0.012, size: w.phone ? 1.5 : 2.2, aspect: tex.aspect, alpha: 1, k: 0, rot: 0, tilt: 1, danger: 0, cere: 0, sq: 0, flat: true, mint: 0, strike: 0 }
  w.stamps.push(s)
  burst(w, [x, 0.05, z], 28, 'ember', { sp1: 1.4, up1: 1.2, s0: 0.012, s1: 0.026 })
  st.track(gsap.timeline()
    .to(s, { k: 1, duration: 1.2 }, 0)
    .to(s, { alpha: 0, duration: 1.4 }, 1.6)
    .call(() => { w.stamps = w.stamps.filter((o) => o !== s); tex.dispose() }))
}
