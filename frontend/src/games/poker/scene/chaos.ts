/** Chaos as matter and mint light (spec F2 §7.5), from the mockup: a played card flies from its
 * owner's hand or plate to the fan beside the pot and slams with mint sparks; the Coringa burns into
 * the joker for its owner (another seat's flashes, its plate names the card); the inverted hand turns
 * the board end over end and the light comes from below; the Espiã's loupe slides to the target and
 * its card turns up for the spy only; Três cartas deals a third card while the two make room. */

import gsap from 'gsap'
import { sample, sound } from '../../kit/audio'
import { lerp, Q, type Vec3 } from '../../kit/render/math'
import { burst, rnd } from '../../kit/scene/effects'
import { freeSpot } from './fit'
import { activePose, boardPose, boxTop, claim, downQ, halfOutPose, PILE_ASKEW, pilePose, seatCardPose, setFace, yawQ } from './place'
import type { Stage } from './stage'
import type { CardObj, Mark } from '../../kit/scene/world'

const PI = Math.PI

/** A card played by the seat at `place` (null: nobody's) lands in the fan, `slot` its place there. */
export async function reveal(st: Stage, id: string, place: number | null, slot: number): Promise<void> {
  const w = st.w
  const pose = activePose(w, slot)
  const c = claim(st.card(`x${slot}`))
  setFace(c, id === 'poker.wild_card' ? 'joker' : id, true)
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

/** Three cards for a seat: the third comes off the deck while the other two make room. */
export async function dealExtra(st: Stage, place: number, seat: number, faces: (string | null)[], mine: boolean): Promise<void> {
  const w = st.w
  const tl = gsap.timeline()
  faces.forEach((code, k) => {
    const c = st.card(`s${seat}:${k}`)
    const pose = seatCardPose(w, place, k, faces.length, false, mine)
    if (k < faces.length - 1) { tl.add(st.moveCard(c, pose, { dur: 0.3, arc: 0.05 }), 0); return }
    claim(c)
    setFace(c, code)
    c.p = [w.fixed.box[0], 0.24, w.fixed.box[1]]; c.q = downQ(0.1); c.s = 1; c.vis = true; c.alpha = 1; c.mint = 0.6
    tl.add(st.moveCard(c, pose, { dur: 0.42, arc: 0.4, onStart: () => sample('card-slide', 0.5) }), 0.15)
    tl.to(c, { mint: 0, duration: 1.0 }, 1.0)
  })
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

/** The Espiã: the loupe slides to the target's spied card, which slides out beside its partner (both
 * face down) and turns up under the glass for the spy only (`face`: what I see, or null). */
export async function spyOn(st: Stage, targetPlace: number, targetSeat: number, index: number, count: number, face: string | null): Promise<void> {
  const w = st.w, lp = w.loupe
  const c = st.card(`s${targetSeat}:${index}`)
  const g = w.geo[targetPlace]
  if (!lp.vis && g) { lp.vis = 1; lp.p = [g.sign[0] * 0.6, 0.26, g.sign[1] * 0.6] }
  const shown = seatCardPose(w, targetPlace, index, count, true, false)
  const to: Vec3 = [shown.p[0], 0.32, shown.p[2]]
  const from: Vec3 = [...lp.p]
  const s = { u: 0 }
  await st.done(gsap.to(s, {
    u: 1, duration: w.reduced ? 0.01 : 0.8, ease: 'power2.inOut',
    onUpdate: () => { lp.p = [lerp(from[0], to[0], s.u), lerp(from[1], to[1], s.u) + Math.sin(s.u * PI) * 0.4, lerp(from[2], to[2], s.u)]; lp.q = Q.axis(0, 1, 0, -0.5 + s.u * 0.9) },
  }))
  lp.lens = 1.6
  sound('lens')
  // the partner cards move aside too (still face down), so none lies on another
  for (let k = 0; k < count; k++) {
    if (k === index) continue
    const o = st.card(`s${targetSeat}:${k}`), op = seatCardPose(w, targetPlace, k, count, true, false)
    st.moveCard(o, { p: [op.p[0], 0.006, op.p[2]], q: o.q, s: o.s }, { dur: 0.35, arc: 0.05 })
  }
  if (face) {
    setFace(c, face)
    await st.done(st.moveCard(c, { p: [shown.p[0], 0.012, shown.p[2]], q: yawQ(0), s: c.s }, { dur: 0.4, arc: 0.1 }))
    c.mint = 0.5
  } else await st.done(st.moveCard(c, { p: [shown.p[0], 0.006, shown.p[2]], q: c.q, s: c.s }, { dur: 0.35, arc: 0.05 }))
}

/** The Coringa: mine burns into the joker in mint fire; another seat's flashes and its plate names it. */
export async function wildReveal(st: Stage, boardIndex: number, mine: boolean, place: number | null, code: string): Promise<void> {
  const w = st.w
  const c = st.card(`b${boardIndex}`)
  if (!mine) {
    sound('flame', 0.6)
    const tl0 = gsap.timeline()
    tl0.to(c, { mint: 0.8, light: c.light + 0.5, duration: 0.25 }).to(c, { mint: 0, light: c.light, duration: 0.8 }, '+=0.5')
    tl0.call(() => burst(w, [c.p[0], 0.1, c.p[2]], 10, 'mint', { sp0: 0.2, sp1: 1.0 }), undefined, 0.1)
    if (place !== null) st.plateSay(place, st.words.wildOn(code), true, 0.4)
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

/** A pile card takes the place of the card it shows going (a hole card, a card half out of the box). */
function takeOver(c: CardObj, from: CardObj): void {
  claim(from)
  Object.assign(c, { p: [...from.p], q: [...from.q], s: from.s, vis: true, alpha: 1, burn: from.burn, mint: from.mint, light: 0 })
  setFace(c, from.code)
  from.vis = false
}

/** Troca: each card of `out` (the seat's hole indexes) turns down where it lies and slides to the pile
 * (the phone has no felt for it: it goes under the box); the next card of the deck comes off the box
 * into its place, mine (`fresh` its faces) turned up with a slam; another's stays face down. */
export async function swapCards(st: Stage, place: number, seat: number, out: number[], fresh: (string | null)[], mine: boolean): Promise<void> {
  const w = st.w
  const n = [...w.cards.values()].filter((c) => c.vis && c.key.startsWith(`s${seat}:`)).length
  const tl = gsap.timeline()
  let k = pileTop(st)
  out.forEach((index, j) => {
    const hole = st.card(`s${seat}:${index}`)
    const gone = claim(st.card(`pile${k}`))
    takeOver(gone, hole)
    const at = j * 0.2
    tl.add(st.moveCard(gone, pilePose(w, k, PILE_ASKEW.swap), { dur: 0.42, arc: 0.25, onStart: () => sample('card-slide', 0.5), onComplete: () => setFace(gone, null) }), at)
    if (w.phone) tl.to(gone, { alpha: 0, duration: 0.25, onComplete: () => { gone.vis = false; gone.alpha = 1 } }, at + 0.5)
    else k++
    // the new one comes off the deck face down where the old one lay
    const c = claim(hole)
    setFace(c, fresh[j] ?? null)
    Object.assign(c, { p: boxTop(w), q: downQ(0), s: 1, vis: false, burn: 0, mint: 0 })
    const pose = seatCardPose(w, place, index, n, false, mine)
    tl.call(() => { c.vis = true }, undefined, at + 0.35)
    if (mine) {
      // mine comes face down over its place, then turns up as it lands, with a slam
      tl.add(st.moveCard(c, { p: [pose.p[0], pose.p[1] + 0.25, pose.p[2]], q: Q.mul(pose.q, Q.axis(0, 0, 1, PI)), s: pose.s }, { dur: 0.42, arc: 0.35, onStart: () => sample('card-slide', 0.5) }), at + 0.35)
      tl.add(st.moveCard(c, pose, { dur: 0.3, arc: 0.1, onStart: () => sample('card-place', 0.5) }), at + 0.8)
      tl.call(() => st.slamCard(c, 0.5), undefined, at + 1.1)
    } else tl.add(st.moveCard(c, pose, { dur: 0.45, arc: 0.3, onStart: () => sample('card-slide', 0.5) }), at + 0.35)
  })
  await st.done(tl)
  if (!mine) st.plateSay(place, st.words.swapped, true)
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

/** The hand is over: the inverted light ends, the loupe leaves, the fan's cards leave as a fold does. */
export function chaosEnd(st: Stage): void {
  const w = st.w
  if (w.fx.up > 0) { sound('swell', false); st.track(gsap.to(w.fx, { up: 0, duration: 1 })); st.track(gsap.to(w.lamp, { ti: 1, duration: 1 })) }
  if (w.loupe.vis) st.track(gsap.to(w.loupe, { vis: 0, duration: 0.4, onComplete: () => { w.loupe.lens = 1 } }))
  const fan = [...w.cards.values()].filter((c) => c.key.startsWith('x') && c.vis)
  if (fan.length) st.tossAway(fan)
  w.marks = w.marks.filter((m) => !m.chaos)
}
