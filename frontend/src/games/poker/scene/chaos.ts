/** Chaos as matter and mint light (spec F2 §7.5), from the mockup: a played card flies from its
 * owner's hand or plate to the fan beside the pot and slams with mint sparks; the Coringa burns into
 * the joker for its owner (another seat's flashes, its plate names the card); the inverted hand turns
 * the board end over end and the light comes from below; the Espiã's loupe slides to the target and
 * its card turns up for the spy only; Três cartas deals a third card while the two make room. */

import gsap from 'gsap'
import type { HandRank } from '../../../net/protocol'
import { sample, sound } from '../../kit/audio'
import { lerp, Q, type Vec3 } from '../../kit/render/math'
import { burst, flyChips, rnd, shake } from '../../kit/scene/effects'
import { freeSpot } from './fit'
import { activePose, boardPose, boxTop, chaosHandPose, claim, downQ, dropChaosWords, halfOutPose, loupeOver, objectPose, peekPose, PILE_ASKEW, pilePose, ribbonPose, seatCardPose, setChaosFace, setFace, yawQ } from './place'
import type { Stage } from './stage'
import { type Beat, type CardObj, liftZ, type Mark, type StampObj, type StoodObj } from '../../kit/scene/world'

const PI = Math.PI

/** A card played by the seat at `place` (null: nobody's) lands in the fan, `slot` its place there; `id` as
 * its owner held it ("poker.swap+" improved). */
export async function reveal(st: Stage, id: string, place: number | null, slot: number): Promise<void> {
  const w = st.w
  const pose = activePose(w, slot)
  const c = claim(st.card(`x${slot}`))
  setChaosFace(c, id, true)
  Object.assign(c, { alpha: 1, burn: 0, gold: 0, light: 0.3, s: 0.85, mint: 0.9 })
  let from: Vec3
  const mine = place === 0 && w.me !== null
  const g = place === null ? undefined : w.geo[place]
  if (mine) {
    const h = [...w.cards.values()].find((x) => x.key.startsWith('h') && x.vis && x.code === id)
    from = h ? [...h.p] : [w.geo[0]!.cards[0], 0.6, w.geo[0]!.cards[1]]
    if (h) h.vis = false
  } else if (g) from = [g.sign[0], 1.0, g.sign[1]]
  else from = [pose.p[0], 4.0, pose.p[2]]
  c.p = from
  c.q = place === null ? yawQ(0.2) : downQ(0.2)
  c.vis = true
  sound('whoosh', 0.5, 400, 1800)
  const tl = gsap.timeline()
  tl.add(st.moveCard(c, pose, { dur: place === null ? 0.42 : 0.5, arc: place === null ? 0 : 0.8, ease: 'power3.in', spin: place === null ? 0 : PI * 2 }), 0)
  tl.call(() => {
    st.slamCard(c, 1)
    sound('boom', 0.4)
    sound('sparkle', 6)
    w.marks.push({ x: pose.p[0], z: pose.p[2], r: 0.9, kind: 2, k: 0.5, keep: true, chaos: true })
    burst(w, [pose.p[0], 0.1, pose.p[2]], 18, 'mint', { sp0: 0.4, sp1: 1.6 })
    // the name: in brass on the phone's free middle band (the desktop's cartouche lights up instead)
    if (w.phone) {
      const name = st.words.card(id), sz = 0.7
      const sp = freeSpot(w, st.scene.renderer.camera.scale, [[0, -0.45], [0, -1.62], [0, 0.45]], sz * Math.max(1, name.length * 0.6) * 0.42, sz * 0.3, 0.4, null, true)
      st.stamp(name, { at: [sp.at[0], 0.4, sp.at[1]], size: sz * sp.scale, hold: 1.3, wave: true })
    }
  }, undefined, place === null ? 0.42 : 0.5)
  tl.to({}, { duration: 0.9 })
  await st.done(tl)
}

/** Three cards for a seat: the third comes off the deck while the other two make room. It is the one half out
 * of the box when there is one: `kept` of the two of my Três cartas+, or the card a Raio-X showed. A Três
 * cartas+ (`left`) leaves the other one, face down, on the pile. */
export async function dealExtra(st: Stage, place: number, seat: number, faces: (string | null)[], mine: boolean, { kept = 0, left = false } = {}): Promise<void> {
  const w = st.w
  const out = halfOut(st), from = out[kept]
  const tl = gsap.timeline()
  faces.forEach((code, k) => {
    const c = st.card(`s${seat}:${k}`)
    const pose = seatCardPose(w, place, k, faces.length, false, mine)
    if (k < faces.length - 1) { tl.add(st.moveCard(c, pose, { dur: 0.3, arc: 0.05 }), 0); return }
    claim(c)
    setFace(c, code)
    c.p = from ? [...from.p] : [w.fixed.box[0], 0.24, w.fixed.box[1]]; c.q = downQ(0.1); c.s = 1; c.vis = true; c.alpha = 1; c.burn = 0; c.mint = 0.6
    if (from) claim(from).vis = false
    tl.add(st.moveCard(c, pose, { dur: 0.42, arc: 0.4, onStart: () => sample('card-slide', 0.5) }), 0.15)
    tl.to(c, { mint: 0, duration: 1.0 }, 1.0)
  })
  if (left) {
    const k = pileTop(st), gone = claim(st.card(`pile${k}`)), other = out[1 - kept]
    if (other) { takeOver(gone, other); gone.burn = 0; gone.mint = 0 }
    else { setFace(gone, null); Object.assign(gone, { p: boxTop(w), q: downQ(0), s: 1, vis: true, alpha: 1, burn: 0, mint: 0 }) }
    toPile(st, tl, gone, k, 0.25)
  }
  await st.done(tl)
}

/** The hand turns upside down: every board card spins end over end, the light comes from below. */
export async function invertBoard(st: Stage, board: number): Promise<void> {
  const w = st.w
  sound('swell', true)
  const tl = gsap.timeline()
  tl.to(w.fx, { up: 0.55, duration: w.reduced ? 0 : 1.2 }, 0)
  tl.to(w.lamp, { ti: 0.55, duration: w.reduced ? 0 : 1.2 }, 0)
  for (let k = 0; k < board; k++) {
    const c = st.card(`b${k}`)
    if (c.vis) tl.add(st.moveCard(c, boardPose(w, k, true), { dur: 0.6, arc: 0.5, spin: PI * 2, ease: 'power2.inOut' }), 0.2 + k * 0.12)
  }
  await st.done(tl)
}

/** The Espiã: the loupe slides to the target's cards, which slide apart (face down); the ones it looks at
 * (`seen`: their places in the hand, two of them with an Espiã+) turn up under the glass for the spy only
 * (`faces`: what I see of the hand, or null). */
export async function spyOn(st: Stage, targetPlace: number, targetSeat: number, seen: number[], faces: (string | null)[]): Promise<void> {
  const w = st.w, lp = w.loupe
  const g = w.geo[targetPlace]
  if (!lp.vis && g) { lp.vis = 1; lp.p = [g.sign[0] * 0.6, 0.26, g.sign[1] * 0.6] }
  const to = loupeOver(w, targetPlace, seen, faces.length)
  const from: Vec3 = [...lp.p]
  const s = { u: 0 }
  await st.done(gsap.to(s, {
    u: 1, duration: w.reduced ? 0.01 : 0.8, ease: 'power2.inOut',
    onUpdate: () => { lp.p = [lerp(from[0], to[0], s.u), lerp(from[1], to[1], s.u) + Math.sin(s.u * PI) * 0.4, lerp(from[2], to[2], s.u)]; lp.q = Q.axis(0, 1, 0, -0.5 + s.u * 0.9) },
  }))
  lp.lens = 1.6
  sound('lens')
  await Promise.all(faces.map(async (face, k) => {
    const c = st.card(`s${targetSeat}:${k}`), apart = seatCardPose(w, targetPlace, k, faces.length, true, false)
    // the partner cards move aside too (still face down), so none lies on another
    if (!face || !seen.includes(k)) { await st.done(st.moveCard(c, { p: [apart.p[0], 0.006, apart.p[2]], q: c.q, s: c.s }, { dur: 0.35, arc: 0.05 })); return }
    setFace(c, face)
    await st.done(st.moveCard(c, { p: [apart.p[0], 0.012, apart.p[2]], q: yawQ(0), s: c.s }, { dur: 0.4, arc: 0.1 }))
    c.mint = 0.5
  }))
}

/** A run's boss looks at a card of mine: their loupe leaves their plate and stays over it. */
export async function peekAt(st: Stage, place: number, index: number, count: number): Promise<void> {
  const w = st.w, lp = w.peek, g = w.geo[place]
  const to = peekPose(w, index, count)
  const from: Vec3 = g ? [g.sign[0], 0.5, g.sign[1]] : [...to.p]
  Object.assign(lp, { p: [...from], q: to.q, vis: 0, lens: 1, size: to.s })
  const s = { u: 0 }
  const tl = gsap.timeline()
  tl.to(lp, { vis: 1, duration: 0.25, ease: 'back.out(1.6)' }, 0)
  tl.to(s, {
    u: 1, duration: 0.85, ease: 'power2.inOut',
    onUpdate: () => { lp.p = [lerp(from[0], to.p[0], s.u), lerp(from[1], to.p[1], s.u) + Math.sin(s.u * PI) * 0.5, lerp(from[2], to.p[2], s.u)]; lp.q = Q.mul(to.q, Q.axis(0, 1, 0, (1 - s.u) * -1.2)) },
  }, 0.1)
  tl.call(() => { lp.lens = 1.35; sound('lens') })
  tl.to({}, { duration: 0.35 })
  await st.done(tl)
}

/** Chaos cards out of the house's box: mine turn up in my hand; another's keep their backs and go into its
 * plate, which counts them. `from`: how many it already held. */
export interface ChaosDeal { place: number; from: number; faces: (string | null)[]; mine: boolean }
export async function dealChaos(st: Stage, deals: ChaosDeal[]): Promise<void> {
  const w = st.w
  const tl = gsap.timeline()
  let n = 0
  for (const { place, from, faces, mine } of deals) {
    const g = w.geo[place]
    faces.forEach((id, i) => {
      const c = claim(st.card(mine ? `h${from + i}` : `gift${place}:${i}`))
      setChaosFace(c, id)
      Object.assign(c, { p: boxTop(w), q: downQ(0.1), s: 0.8, vis: false, gold: 0, burn: 0, mint: 0.7, light: 0.3 })
      const at = n++ * 0.16
      tl.call(() => { c.vis = true; sample('card-slide', 0.5) }, undefined, at)
      if (mine) {
        const pose = chaosHandPose(w, from + i)
        tl.add(st.moveCard(c, pose, { dur: 0.6, arc: 0.7, spin: PI * 2, ease: 'power2.inOut', onComplete: () => sample('card-place', 0.5) }), at)
        tl.to(c, { mint: 0.25, duration: 0.6 }, at + 0.6)
        return
      }
      if (!g) return
      tl.add(st.moveCard(c, { p: [g.sign[0], 0.45, g.sign[1]], q: downQ(0), s: 0.5 }, { dur: 0.55, arc: 0.5, spin: PI * 2, ease: 'power2.inOut' }), at)
      tl.call(() => {
        c.vis = false
        const sg = w.signs[place]
        if (!sg) return
        sg.chaos = from + i + 1
        st.scene.drawLabels()
        sample('card-place', 0.5)
        gsap.fromTo(sg, { pop: 0.14 }, { pop: 0, duration: 0.6, ease: 'back.out(3)' })
      }, undefined, at + 0.55)
    })
  }
  tl.to({}, { duration: 0.25 })
  await st.done(tl)
}

/** The Coringa: my board cards (`codes`; `board` their places) burn into jokers in mint fire, one after the
 * other; another seat's flash, and its plate names them once. */
export async function wildReveal(st: Stage, board: number[], mine: boolean, place: number | null, codes: string[]): Promise<void> {
  if (!mine && place !== null) st.plateSay(place, st.words.wildOn(...codes), true, 0.4)
  for (const k of board) await wildCard(st, k, mine)
}
async function wildCard(st: Stage, boardIndex: number, mine: boolean): Promise<void> {
  const w = st.w
  const c = st.card(`b${boardIndex}`)
  if (!mine) {
    sound('flame', 0.6)
    const tl0 = gsap.timeline()
    tl0.to(c, { mint: 0.8, light: c.light + 0.5, duration: 0.25 }).to(c, { mint: 0, light: c.light, duration: 0.8 }, '+=0.5')
    tl0.call(() => burst(w, [c.p[0], 0.1, c.p[2]], 10, 'mint', { sp0: 0.2, sp1: 1.0 }), undefined, 0.1)
    await st.done(tl0)
    return
  }
  sound('flame', 1.3)
  const tl = gsap.timeline()
  tl.to(c, { burn: 1, duration: w.reduced ? 0.01 : 1.3, ease: 'power1.in' })
  tl.to(c, { mint: 0.65, duration: 0.4 }, 1.0)
  if (!w.reduced) for (let k = 0; k < 12; k++) tl.call(() => burst(w, [c.p[0] + rnd(w, -0.28, 0.28), 0.05, c.p[2] + rnd(w, -0.4, 0.4)], 4, 'flame', { s0: 0.08, s1: 0.16, l0: 0.4, l1: 0.8, sp0: 0.05, sp1: 0.3, up0: 0.4, up1: 1.2 }), undefined, k * 0.1)
  tl.call(() => { w.marks.push({ x: c.p[0], z: c.p[2], r: 0.8, kind: 2, k: 0.45 }); st.slamCard(c, 0.6) }, undefined, 1.3)
  await st.done(tl)
}

/** The cards I may pick (a Coringa's board cards, the cards of the seats an Espiã may target) breathe in mint until I choose; under reduced motion they hold it. */
export function pickGlow(st: Stage, keys: string[], on: boolean): void {
  const w = st.w
  for (const key of keys) {
    const c = st.card(key)
    gsap.killTweensOf(c, 'mint,light')
    for (const m of w.marks) if (m.pick === key) gsap.killTweensOf(m)
    w.marks = w.marks.filter((m) => m.pick !== key)
    if (!on) { c.mint = 0; c.light = 0; continue }
    // the card lights its own edge, and casts a soft mint light on the felt under it
    const m: Mark = { x: c.p[0], z: c.p[2], r: 0.55 * c.s, kind: 2, k: 0.5, pick: key }
    w.marks.push(m)
    if (w.reduced) { c.mint = 0.6; continue }
    c.mint = 0.2
    gsap.to(c, { mint: 0.75, light: c.light + 0.2, duration: 0.55, yoyo: true, repeat: -1, ease: 'sine.inOut' })
    gsap.fromTo(m, { k: 0.3 }, { k: 0.7, duration: 0.55, yoyo: true, repeat: -1, ease: 'sine.inOut' })
  }
}

/* ---------- the wave 1 cards that move real cards (DESIGN.md §10), from the mockup's swapFx, burnFx, xrayFx ---------- */

/** The discard pile's cards on the table now: the next one lies on them. */
const pileTop = (st: Stage) => [...st.w.cards.values()].filter((c) => c.vis && c.key.startsWith('pile')).length

/** The Raio-X's cards half out of the box, in order. */
const halfOut = (st: Stage) => [...st.w.cards.values()].filter((c) => c.vis && c.key.startsWith('ray')).sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }))

/** A card on its way to the k-th place of the pile, face down (the phone has no felt for it: it goes under
 * the box). */
function toPile(st: Stage, tl: gsap.core.Timeline, gone: CardObj, k: number, at: number): void {
  tl.add(st.moveCard(gone, pilePose(st.w, k, PILE_ASKEW.swap), { dur: 0.42, arc: 0.25, onStart: () => sample('card-slide', 0.5), onComplete: () => setFace(gone, null) }), at)
  if (st.w.phone) tl.to(gone, { alpha: 0, duration: 0.25, onComplete: () => { gone.vis = false; gone.alpha = 1 } }, at + 0.5)
}

/** A pile card takes the place of the card it shows going (a hole card, a card half out of the box). */
function takeOver(c: CardObj, from: CardObj): void {
  claim(from)
  Object.assign(c, { p: [...from.p], q: [...from.q], s: from.s, vis: true, alpha: 1, burn: from.burn, mint: from.mint, light: 0 })
  setFace(c, from.code)
  from.vis = false
}

/** Troca: each card of `out` (the seat's hole indexes) turns down where it lies and slides to the pile;
 * the next card of the deck (half out of the box, if a Raio-X shows it) comes off the box into its place, mine (`fresh` its faces) turned up with a slam; another's stays face down. */
export async function swapCards(st: Stage, place: number, seat: number, out: number[], fresh: (string | null)[], mine: boolean): Promise<void> {
  const w = st.w
  const n = [...w.cards.values()].filter((c) => c.vis && c.key.startsWith(`s${seat}:`)).length
  const rays = halfOut(st)
  const tl = gsap.timeline()
  const top = pileTop(st)
  out.forEach((index, j) => {
    const hole = st.card(`s${seat}:${index}`)
    const gone = claim(st.card(`pile${top + j}`))
    takeOver(gone, hole)
    const at = j * 0.2
    toPile(st, tl, gone, top + j, at)
    // the new one comes off the deck face down where the old one lay
    const c = claim(hole), ray = rays[j]
    setFace(c, fresh[j] ?? null)
    Object.assign(c, { p: ray ? [...ray.p] : boxTop(w), q: downQ(0), s: 1, vis: false, burn: 0, mint: 0 })
    const pose = seatCardPose(w, place, index, n, false, mine)
    tl.call(() => { c.vis = true; if (ray) ray.vis = false }, undefined, at + 0.35)
    if (mine) {
      // mine comes face down over its place, then turns up as it lands, with a slam
      tl.add(st.moveCard(c, { p: [pose.p[0], pose.p[1] + 0.25, pose.p[2]], q: Q.mul(pose.q, Q.axis(0, 0, 1, PI)), s: pose.s }, { dur: 0.42, arc: 0.35, onStart: () => sample('card-slide', 0.5) }), at + 0.35)
      tl.add(st.moveCard(c, pose, { dur: 0.3, arc: 0.1, onStart: () => sample('card-place', 0.5) }), at + 0.8)
      tl.call(() => st.slamCard(c, 0.5), undefined, at + 1.1)
    } else tl.add(st.moveCard(c, pose, { dur: 0.45, arc: 0.3, onStart: () => sample('card-slide', 0.5) }), at + 0.35)
  })
  await st.done(tl)
  if (!mine) st.plateSay(place, st.words.swapped(out.length > 1), true)
}

/** Queima: the next card of the board leaves the box face down for the pile (a card already half out of
 * the box, a Raio-X's, goes from there), its edge singes and keeps a thin mint line: the burns stay
 * countable until the hand ends. */
export async function burnNext(st: Stage, count = 1): Promise<void> {
  const w = st.w
  const out = halfOut(st)
  const tl = gsap.timeline()
  let k = pileTop(st)
  for (let n = 0; n < count; n++, k++) {
    const c = claim(st.card(`pile${k}`))
    const ray = out[n]
    if (ray) takeOver(c, ray)
    else { setFace(c, null); Object.assign(c, { p: boxTop(w), q: downQ(0), s: 1, vis: true, alpha: 1, burn: 0, mint: 0 }) }
    const at = n * 0.32
    tl.add(st.moveCard(c, pilePose(w, k, PILE_ASKEW.burn + n * 0.16), { dur: 0.45, arc: 0.3, onStart: () => sample('card-slide', 0.5) }), at)
    // the glass thins to a plain back as it leaves (a burn in (0, 1] would be another card's light): nobody sees it again
    if (c.burn > 1) { tl.to(c, { burn: 1.001, duration: 0.25 }, at); tl.set(c, { burn: 0 }, at + 0.25) }
    if (c.mint > 0) tl.to(c, { mint: 0, duration: 0.25 }, at)
    tl.call(() => setFace(c, null), undefined, at + 0.3)
    tl.to(c, { burn: -1, duration: 0.7, ease: 'power2.out' }, at + 0.3)
    tl.to(c, { mint: 0.45, duration: 0.5 }, at + 0.5)
  }
  await st.done(tl)
}

/** Raio-X: the next cards of the board slide half out of the box; for whoever played it the back
 * turns to frosted glass with the face in mint behind it (`faces`), for the others a back with a mint rim. */
export async function xrayPeek(st: Stage, faces: (string | null)[], mine: boolean): Promise<void> {
  const w = st.w
  const tl = gsap.timeline()
  faces.forEach((face, k) => {
    const c = claim(st.card(`ray${k}`))
    setFace(c, mine ? face : null)
    Object.assign(c, { p: boxTop(w), q: downQ(0), s: 1, vis: true, alpha: 1, burn: 0, mint: 0 })
    const at = k * 0.25
    tl.add(st.moveCard(c, halfOutPose(w, k), { dur: 0.55, arc: 0.03, ease: 'power2.out', onStart: () => sample('card-slide', 0.35) }), at)
    if (mine) { tl.set(c, { burn: 1.001 }, at + 0.5); tl.to(c, { burn: 2, duration: 0.6, ease: 'power1.inOut' }, at + 0.5) }
    else tl.to(c, { mint: 0.6, duration: 0.4 }, at + 0.5)
  })
  await st.done(tl)
}

/* ---------- the Mordaça, the Rede and the Degrau: objects on the felt ---------- */

/** The Mordaça: a ribbon of mint silk drops round the pot and ties; another's plate says "Travou" (`hand`:
 * for the whole hand). */
export async function gagTie(st: Stage, place: number | null, mine: boolean, hand: boolean): Promise<void> {
  const w = st.w, r = w.ribbon, pose = ribbonPose(w)
  gsap.killTweensOf(r); gsap.killTweensOf(r.p)
  Object.assign(r, { p: [pose.p[0], 0.25, pose.p[2]], q: pose.q, s: pose.s, vis: 0 })
  const tl = gsap.timeline()
  tl.to(r, { vis: 1, duration: 0.25 }, 0)
  tl.fromTo(r, { s: pose.s * 1.35 }, { s: pose.s, duration: 0.55, ease: 'back.out(1.6)' }, 0)
  tl.to(r.p, { 1: 0, duration: 0.45, ease: 'power3.in' }, 0)
  tl.call(() => sample('chips-handle', 0.35), undefined, 0.42)
  await st.done(st.track(tl))
  if (!mine && place !== null) st.plateSay(place, st.words.locked(hand), true)
}

/** The cap is over: the ribbon slips off the pot. */
export async function gagOff(st: Stage): Promise<void> {
  const r = st.w.ribbon
  if (r.vis < 0.01) return
  gsap.killTweensOf(r); gsap.killTweensOf(r.p)
  const tl = gsap.timeline()
  tl.to(r.p, { 1: 0.3, duration: 0.45, ease: 'power2.in' }, 0)
  tl.to(r, { vis: 0, duration: 0.45, ease: 'power2.in' }, 0)
  await st.done(st.track(tl))
}

/** A Rede's net or a Degrau's step rises out of the felt by its owner's cards, at its kind's spot. */
export async function standObject(st: Stage, kind: 'net' | 'step', place: number): Promise<void> {
  const w = st.w
  const pose = objectPose(w, kind, place)
  const o: StoodObj = { kind, place, p: [pose.p[0], -0.12, pose.p[2]], q: pose.q, s: pose.s, vis: 0 }
  w.objects.push(o)
  const tl = gsap.timeline()
  tl.to(o, { vis: 1, duration: 0.3, ease: 'power2.out' }, 0)
  tl.to(o.p, { 1: pose.p[1], duration: 0.45, ease: 'back.out(2.2)' }, 0)
  tl.call(() => sample('card-place', 0.45), undefined, 0.3)
  await st.done(st.track(tl))
}

/** A Rede pays: what came back flies from the pot to its owner's stack; another's plate says "Rede +30". */
export async function netPay(st: Stage, place: number, amount: number, mine: boolean): Promise<void> {
  if (!mine) st.plateSay(place, st.words.netBack(st.format(amount)), true)
  sample('chips-handle', 0.45)
  await flyChips(st.w, { kind: 'pot', place: 0 }, { kind: 'stack', place }, amount, { max: 6, arc: 0.3, stagger: 0.03, spread: 1.2 })
  await st.sleep(0.35)
}

/** A brass word of the Degrau's that stays on the felt until the hand ends: it starts at `from` and rests
 * `rest` high (what the fit measures). */
function brassWord(st: Stage, text: string, from: Vec3, rest: number, size: number, mint: number): StampObj {
  const tex = st.scene.renderer.stampTexture(text)
  const s: StampObj = { text, stamp: tex, p: [...from], y0: rest, size, aspect: tex.aspect, alpha: 0, k: 0, rot: 0, tilt: 0.32, danger: 0, cere: 0, sq: 0, flat: false, mint, strike: 0, chaos: true }
  st.w.stamps.push(s)
  return s
}

/** The Degrau at the showdown. Mine: my hand's name engraves in brass, a mint line strikes it, the stepped
 * name rises above in mint brass and my five cards rise to the step's height; against a real hand of that
 * category the step sinks into the felt, the name goes back down and the cards with it. Another's: its plate
 * says "Par › Dois pares", and the real name again if the step sank. */
export async function stepUp(st: Stage, place: number, real: HandRank, up: HandRank, sank: boolean, best: string[], mine: boolean): Promise<void> {
  const w = st.w
  const log = (b: Beat) => { w.trace?.push(b) }
  const step = w.objects.find((o) => o.kind === 'step' && o.place === place && o.vis > 0.5)
  const sink = () => {
    const tl = gsap.timeline()
    if (step) tl.to(step.p, { 1: -0.22, duration: 0.7, ease: 'power2.in' }, 0).to(step, { vis: 0, duration: 0.7 }, 0)
    tl.call(() => sample('card-shove', 0.3), undefined, 0.1)
    return tl
  }
  if (!mine) {
    st.plateSay(place, st.words.stepped(real, up), true)
    await st.sleep(0.9)
    if (sank) {
      log({ step: 'sank' })
      st.plateSay(place, st.words.hand(real), true)
      await st.done(st.track(sink()))
    }
    return
  }
  // the two names as one block on the free felt by my cards: the real one, the stepped one risen above it
  const n1 = st.words.hand(real), n2 = st.words.hand(up)
  const size0 = w.phone ? 0.5 : 0.46
  const h1 = st.wordHalf(n1, size0), h2 = st.wordHalf(n2, size0 * 1.12)
  const rise: Vec3 = w.phone ? [0, 0.42, 0.26] : [0, 0.3, 0.26]
  const y = w.phone ? 0.4 : 0.3
  const dz = rise[2] + liftZ(w, rise[1])
  const S = Math.sin((w.elev * PI) / 180)
  const spots: [number, number][] = w.phone ? [[0, -1.62], [-1.1, -1.62], [1.1, -1.62]] : [[-1.52, -1.9], [-1.6, -1.45], [1.95, -1.45], [0.5, -1.55]]
  const cands = spots.map(([x, z]): [number, number] => [x, z + dz / 2])
  const sp = freeSpot(w, st.scene.renderer.camera.scale, cands, Math.max(h1.hw, h2.hw), Math.max(h1.hh, h2.hh) + (dz * S) / 2, y, null, true)
  const at: Vec3 = [sp.at[0], y, sp.at[1] - dz / 2]
  const size = size0 * sp.scale
  const upAt: Vec3 = [at[0] + rise[0], at[1] + rise[1], at[2] + rise[2]]
  const w1 = brassWord(st, n1, [at[0], at[1] + (w.reduced ? 0 : 0.9), at[2]], at[1], size, 0)
  const w2 = brassWord(st, n2, [...at], upAt[1], size * 1.12, 1)
  const lift = 0.04 + 0.135 * (step?.s ?? 1.7)
  const five = best.map((code) => [...w.cards.values()].find((c) => c.vis && c.code === code && (c.key.startsWith('b') || c.key.startsWith('s')))).filter((c): c is CardObj => c !== undefined)
  const rest = five.map((c) => ({ y: c.p[1], light: c.light }))
  const tl = gsap.timeline()
  // my hand's name engraves first
  tl.call(() => log({ step: 'struck', text: real }), undefined, 0)
  tl.to(w1, { alpha: 1, duration: 0.06 }, 0).to(w1.p, { 1: at[1], duration: 0.2, ease: 'power3.in' }, 0)
  tl.call(() => { sound('stamp', 0.8); shake(w, 0.08) }, undefined, 0.2)
  tl.fromTo(w1, { sq: 0.2 }, { sq: 0, duration: 0.35, ease: 'elastic.out(1.1, 0.35)' }, 0.2)
  tl.to(w1, { k: 1, duration: 0.6 }, 0.25)
  // a mint line strikes it
  tl.to(w1, { strike: 1, duration: 0.32, ease: 'power2.inOut' }, 0.9)
  // the stepped name rises above, in mint brass
  tl.call(() => log({ step: 'stepped', text: up }), undefined, 1.3)
  tl.to(w2, { alpha: 1, duration: 0.25 }, 1.3).to(w2.p, { 0: upAt[0], 1: upAt[1], 2: upAt[2], duration: 0.55, ease: 'back.out(1.8)' }, 1.3)
  tl.call(() => sound('stamp', 1.0), undefined, 1.6)
  tl.to(w2, { k: 1, duration: 0.7 }, 1.6)
  // my five cards rise to the step's top tread
  tl.call(() => log({ step: 'lift', cards: five.map((c) => c.code!) }), undefined, 1.55)
  five.forEach((c, n) => {
    tl.to(c.p, { 1: rest[n]!.y + lift, duration: 0.35, ease: 'power2.out' }, 1.55 + n * 0.05)
    tl.to(c, { light: rest[n]!.light + 0.25, duration: 0.35 }, 1.55 + n * 0.05)
  })
  await st.done(st.track(tl))
  await st.sleep(0.5)
  if (!sank) return
  // against a real hand of that category: the step sinks, the name goes back down, the cards with it
  log({ step: 'sank' })
  const t2 = sink()
  t2.to(w2.p, { 0: at[0], 1: at[1], 2: at[2], duration: 0.5, ease: 'power2.in' }, 0.15).to(w2, { alpha: 0, duration: 0.3 }, 0.4)
  t2.to(w1, { strike: 0, duration: 0.35 }, 0.55)
  five.forEach((c, n) => { t2.to(c.p, { 1: rest[n]!.y, duration: 0.4, ease: 'power2.in' }, 0.1); t2.to(c, { light: rest[n]!.light, duration: 0.4 }, 0.1) })
  await st.done(st.track(t2))
}

/** The hand is over: the inverted light ends, the loupe leaves, the fan's cards leave as a fold does. */
export function chaosEnd(st: Stage): void {
  const w = st.w
  if (w.fx.up > 0) { sound('swell', false); st.track(gsap.to(w.fx, { up: 0, duration: 1 })); st.track(gsap.to(w.lamp, { ti: 1, duration: 1 })) }
  if (w.loupe.vis) st.track(gsap.to(w.loupe, { vis: 0, duration: 0.4, onComplete: () => { w.loupe.lens = 1 } }))
  if (w.peek.vis) st.track(gsap.to(w.peek, { vis: 0, duration: 0.4, onComplete: () => { w.peek.lens = 1 } }))
  const fan = [...w.cards.values()].filter((c) => c.key.startsWith('x') && c.vis)
  if (fan.length) st.tossAway(fan)
  w.marks = w.marks.filter((m) => !m.chaos)
  // the wave's objects leave with the cards: the ribbon slips off, the nets and steps fade, the Degrau's words go
  void gagOff(st)
  for (const o of w.objects) if (o.vis > 0) st.track(gsap.to(o, { vis: 0, duration: 0.5 }))
  const words = w.stamps.filter((s) => s.chaos && s.alpha > 0)
  if (words.length) st.track(gsap.to(words, { alpha: 0, duration: 0.4, onComplete: () => dropChaosWords(w) }))
}
