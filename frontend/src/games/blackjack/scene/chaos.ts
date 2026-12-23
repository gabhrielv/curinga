/** The 21's chaos as objects with mint light (spec §5.9, §5.10), from the approved mockup: at a
 * round's boundary expired events leave and new ones enter (the Limite móvel's dial clicks a number
 * at a time, the drunk dealer's whisky stands by the shoe, the cursed shoe smokes, the SEGURO tokens
 * fly to every seat that gained a use, the gala's champagne bucket grows under the shoe and the lamp
 * warms, the Divisão livre's blade slides out of the shoe to my circle, the Carta virada's mirror and the
 * Curinga's bell grow in), and the felt's print burns
 * and reprints; a card played while bets are open flies to the cartouche (a bot's shows on the stage
 * with its plate first); the Draft's card stands in the crupiê's box. The rules stay the server's: this only stages what the views say. */

import gsap from 'gsap'
import type { BlackjackPlayView, BlackjackView, ChaosEventView } from '../../../net/protocol'
import { sample, sound } from '../../kit/audio'
import { lerp, type Vec3 } from '../../kit/render/math'
import { burst } from '../../kit/scene/effects'
import type { CardObj } from '../../kit/scene/world'
import { LABEL } from './labels'
import { arcRules, COLLECTIVE, EVENT, marksOf, rulesOf } from './model'
import { BLADE_YAW, cardOf, chaosKey, downQ, LAMP_GALA, LAMP_HOUSE, pickPose, shoeTop, STAKE_KEY, stakePose, yawQ } from './place'
import { arcPoints, type DrunkVariant, type PrintLines, printLines } from './print'
import type { Stage } from './stage'

/** The same event (its remaining rounds aside). */
export const sameEvent = (a: ChaosEventView, b: ChaosEventView): boolean => a.id === b.id && a.owner === b.owner && JSON.stringify(a.params) === JSON.stringify(b.params)

/** The stand a list of events gives the drunk dealer. */
export const drunkIn = (events: readonly ChaosEventView[]): DrunkVariant | null => {
  const variant = events.find((e) => e.id === EVENT.drunk)?.params.variant
  return variant === 'hit_to_18' || variant === 'stand_on_15' ? variant : null
}
/** A collective card's play as the event it puts on the table. */
export const eventOf = (p: BlackjackPlayView): ChaosEventView => ({ id: p.id, params: p.params, owner: p.owner, remaining: 1 })

/** The felt's three lines as the staging has told the table so far. */
export const linesNow = (st: Stage): PrintLines => {
  const m = st.model
  return printLines(m.target, m.threshold, m.drunk, arcRules(m), st.words.print, m.ownTurn)
}

/** An event leaves the table: what it stood there goes. */
async function eventEnds(st: Stage, e: ChaosEventView): Promise<void> {
  const t = st.t, w = st.w
  st.hooks.live({ kind: 'event', id: e.id, params: e.params, on: false })
  if (e.id === EVENT.moving) await dialTo(st, 21, true)
  if (e.id === EVENT.drunk) st.track(gsap.to(t, { glass: 0, duration: w.reduced ? 0.001 : 0.5, ease: 'power2.in' }))
  if (e.id === EVENT.cursed) { t.curse = false; st.track(gsap.to(t.lights.shoe, { k: 0, duration: 0.6 })) }
  if (e.id === EVENT.gala) { st.track(gsap.to(t.objects, { bucket: 0, duration: w.reduced ? 0.001 : 0.5, ease: 'power2.in' })); w.lamp.tcol = [...LAMP_HOUSE] }
  if (e.id === EVENT.flag) { Object.assign(t.objects, { flagWave: 0, flagUp: 0, flagLift: 0 }); st.track(gsap.to(t.objects, { flag: 0, duration: w.reduced ? 0.001 : 0.5, ease: 'power2.in' })) }
  if (e.id === EVENT.free) { t.objects.bladeAt = null; st.track(gsap.to(t.objects, { blade: 0, duration: w.reduced ? 0.001 : 0.5, ease: 'power2.in' })) }
  if (e.id === EVENT.faceUp) st.track(gsap.to(t.objects, { mirror: 0, duration: w.reduced ? 0.001 : 0.5, ease: 'power2.in' }))
  if (e.id === EVENT.joker) { t.objects.bellSwing = 0; st.track(gsap.to(t.objects, { bell: 0, duration: w.reduced ? 0.001 : 0.5, ease: 'power2.in' })) }
}

/** An event enters the table: its object, its light, its sound. `target`: the limit it sets. */
export async function eventStarts(st: Stage, e: ChaosEventView, target: number): Promise<void> {
  const t = st.t, w = st.w
  st.hooks.fire()
  st.hooks.live({ kind: 'event', id: e.id, params: e.params, on: true })
  if (!w.reduced) sound('swell', true)
  if (e.id === EVENT.moving) await dialTo(st, target)
  if (e.id === EVENT.drunk) {
    const [gx, gz] = st.c.glass
    st.track(gsap.fromTo(t, { glass: 0 }, { glass: 1, duration: w.reduced ? 0.001 : 0.7, ease: 'back.out(2)' }))
    st.track(gsap.to(t.lights.glass, { k: 0.5, duration: 0.7 }))
    if (!w.reduced) { gsap.delayedCall(0.25, () => sound('bell')); burst(w, [gx, 0.3, gz], 12, 'mint', { sp0: 0.2, sp1: 0.9 }) }
    st.beat('glass')
  }
  if (e.id === EVENT.cursed) {
    t.curse = true
    st.track(gsap.to(t.lights.shoe, { k: 0.55, duration: 0.6 }))
    const at = shoeTop(st.c)
    if (!w.reduced) { burst(w, at, 16, 'ember', { sp1: 1.0 }); burst(w, at, 12, 'mint', { sp1: 0.9 }); sound('flame', 1.0) }
    st.beat('smoke')
  }
  if (e.id === EVENT.gala) {
    // the champagne bucket under the shoe, and the lamp warms toward gold (my circle's ring comes with the reprint)
    const [bx, bz] = st.c.objects.bucket
    st.track(gsap.fromTo(t.objects, { bucket: 0 }, { bucket: 1, duration: w.reduced ? 0.001 : 0.7, ease: 'back.out(2)' }))
    if (!w.reduced) { gsap.delayedCall(0.3, () => { sound('snap'); sound('sparkle', 6) }); burst(w, [bx, 0.4, bz], 16, 'mint', { sp0: 0.2, sp1: 1.0 }) }
    w.lamp.tcol = [...LAMP_GALA]
    st.beat('bucket')
  }
  if (e.id === EVENT.flag) {
    // the white flag grows in by my circle, waving a moment, with a whoosh
    const [fx, fz] = st.c.objects.flag
    st.track(gsap.fromTo(t.objects, { flag: 0 }, { flag: 1, duration: w.reduced ? 0.001 : 0.6, ease: 'back.out(2)' }))
    if (!w.reduced) { t.objects.flagWave = 1.4; sound('whoosh', 0.35, 400, 1400, 0.2); burst(w, [fx, 0.2, fz], 12, 'mint', { sp0: 0.2, sp1: 0.9 }) }
    st.beat('flag')
  }
  if (e.id === EVENT.free) await bladeIn(st)
  if (e.id === EVENT.faceUp) {
    // the peek mirror grows in by the crupiê's medallion and catches the light
    const [mx, mz] = st.c.objects.mirror
    st.track(gsap.fromTo(t.objects, { mirror: 0 }, { mirror: 1, duration: w.reduced ? 0.001 : 0.6, ease: 'back.out(2)' }))
    if (!w.reduced) gsap.delayedCall(0.3, () => { burst(w, [mx, 0.12, mz], 6, 'glint', { sp0: 0.05, sp1: 0.4 }); sound('lens') })
    st.beat('mirror', { text: 'in' })
  }
  if (e.id === EVENT.joker) {
    // the bell grows in at the shoe's foot and rings
    const [bx, bz] = st.c.objects.bell
    st.track(gsap.fromTo(t.objects, { bell: 0 }, { bell: 1, duration: w.reduced ? 0.001 : 0.5, ease: 'back.out(2)' }))
    if (!w.reduced) {
      gsap.delayedCall(0.2, () => { sound('bell'); st.track(gsap.fromTo(t.objects, { bellSwing: 1 }, { bellSwing: 0, duration: 1.0 })) })
      burst(w, [bx, 0.3, bz], 14, 'mint', { sp0: 0.2, sp1: 1.0 })
    }
    st.beat('bell', { text: 'in' })
  }
}

/** A round's boundary: the events that end, the ones that enter, the SEGURO tokens, the felt's print,
 * the Draft's card. `played`: the collective cards the round's last move put on the table (the view
 * before does not have them). */
export async function boundary(st: Stage, prev: BlackjackView, next: BlackjackView, played: readonly BlackjackPlayView[] = []): Promise<void> {
  const active = [...prev.events.active, ...played.filter((p) => COLLECTIVE.has(p.id)).map(eventOf)]
  const ended = active.filter((e) => !next.events.active.some((x) => sameEvent(x, e)))
  const started = next.events.active.filter((e) => !active.some((x) => sameEvent(x, e)))
  const m = st.model, w = st.w
  const old = linesNow(st)
  for (const e of ended) await eventEnds(st, e)
  for (const e of started) await eventStarts(st, e, Number(e.params.target ?? next.target))
  // the bust insurance acts at once: a use for every seat that gained one
  const gained = next.seats.filter((s) => !s.eliminated && s.insurance_uses > (prev.seats[s.seat]?.insurance_uses ?? 0)).map((s) => s.seat)
  if (gained.length) await grantTokens(st, gained)
  const rules = rulesOf(next, m.me)
  Object.assign(m, {
    target: next.target, threshold: next.dealer_threshold, drunk: drunkIn(next.events.active), moving: next.events.active.some((e) => e.id === EVENT.moving),
    cursed: next.events.active.some((e) => e.id === EVENT.cursed), rules, marks: marksOf(rules, m.seats[0], m.turn),
  })
  await reprint(st, old, linesNow(st))
  // a drawn event announced for the next round: the pill lights
  if (next.events.pending.some((e) => e.owner === null && !prev.events.pending.some((x) => sameEvent(x, e)))) {
    st.hooks.fire()
    if (!w.reduced) { sound('ping', 3); gsap.delayedCall(0.12, () => sound('ping', 5)) }
  }
  if (next.draft.stake && next.draft.stake !== prev.draft.stake) await stake(st, next.draft.stake)
}

/** The Limite móvel's dial: the crupiê's medallion clicks round a number at a time; back to 21 it
 * becomes the house's C again. */
export async function dialTo(st: Stage, v: number, back = false): Promise<void> {
  const t = st.t, w = st.w, c = st.c
  const from = back && t.dial.on ? Number(t.dial.text) : 21
  t.dial = { on: true, text: String(from), ang: t.dial.ang }
  t.dirty.add(LABEL.house)
  st.scene.drawLabels()
  const n = Math.abs(v - from), dir = v > from ? 1 : -1
  for (let k = 1; k <= n; k++) {
    await st.sleep(0.17)
    t.dial.text = String(from + dir * k)
    if (!w.reduced) {
      st.track(gsap.fromTo(t.dial, { ang: t.dial.ang }, { ang: t.dial.ang - dir * 0.26, duration: 0.12, ease: 'back.out(3)' }))
      sound('click'); sound('tick', k)
    }
    t.dirty.add(LABEL.house)
    st.scene.drawLabels()
    st.beat('dial', { text: t.dial.text })
  }
  if (!w.reduced) {
    burst(w, [c.dealer.medal[0], 0.15, c.dealer.medal[1]], 12, 'mint', { sp0: 0.2, sp1: 0.9 })
    sound('ping', back ? 0 : 4)
    const sg = w.signs[LABEL.house]
    if (sg) st.track(gsap.fromTo(sg, { pop: 0.2 }, { pop: 0, duration: 0.5, ease: 'back.out(3)' }))
  }
  if (back) {
    await st.sleep(0.25)
    t.dial = { on: false, text: '', ang: 0 }
    t.dirty.add(LABEL.house)
    st.scene.drawLabels()
  }
}

const LINE = ['first', 'second', 'third'] as const
/** The felt's print: a changed line burns and the new one reprints (in mint for what an event changed,
 * back in gold once it ends; the third arc empties), with embers along it; my circle's marks burn with
 * the rule that prints them. Reduced motion swaps it. */
export async function reprint(st: Stage, old: PrintLines, lines: PrintLines): Promise<void> {
  const changed = [0, 1, 2].filter((i) => old[i]!.text !== lines[i]!.text || old[i]!.ink !== lines[i]!.ink)
  if (!changed.length) return
  st.beat('reprint', { text: changed.map((i) => LINE[i]).join('+') })
  const R = st.scene.renderer, w = st.w
  const before = st.scene.print?.spans ?? [0, 0, 0]
  if (!st.scene.setPrint(lines, true, st.model.rules, st.model.marks) || w.reduced) { R.printMix = 1; return }
  const spans = st.scene.print!.spans
  R.printMix = 0
  const tl = gsap.timeline()
  tl.to(R, { printMix: 1, duration: 1.8, ease: 'power1.inOut' }, 0)
  tl.call(() => sound('flame', 1.7), undefined, 0.05)
  for (const i of changed) {
    // the embers run along whichever line is longer, the old one burning or the new one printing
    const span = Math.max(spans[i as 0 | 1 | 2], before[i as 0 | 1 | 2])
    if (!span) continue
    for (const [x, z] of arcPoints(st.c.arcs[i as 0 | 1 | 2], span, 18)) {
      tl.call(() => burst(w, [x, 0.02, z], 3, 'ember', { sp0: 0.05, sp1: 0.5, up0: 0.2, up1: 0.7, l0: 0.5, l1: 1.1, s0: 0.012, s1: 0.024 }), undefined, 0.15 + st.rnd(0, 1.3))
    }
  }
  await st.done(tl)
  R.printMix = 1
}

/** The Divisão livre's brass blade slides out of the shoe, turning, and lies down by my circle with a
 * clack and a mint burst. */
async function bladeIn(st: Stage): Promise<void> {
  const O = st.t.objects, w = st.w, [hx, hz] = st.c.objects.blade, from = shoeTop(st.c)
  const at = { p: [...from] as Vec3, yaw: 0 }
  O.blade = 1
  O.bladeAt = at
  const u = { u: 0 }
  await st.done(gsap.to(u, {
    u: 1, duration: w.reduced ? 0.001 : 0.7, ease: 'power2.inOut',
    onUpdate: () => { at.p = [lerp(from[0], hx, u.u), from[1] * (1 - u.u) + Math.sin(u.u * Math.PI) * 0.6, lerp(from[2], hz, u.u)]; at.yaw = lerp(0, BLADE_YAW + Math.PI * 2, u.u) },
  }))
  if (O.bladeAt === at) O.bladeAt = null
  if (!w.reduced) { sound('clack', 0.8); sample('card-shove', 0.4); burst(w, [hx, 0.08, hz], 12, 'mint', { sp0: 0.2, sp1: 0.9 }) }
  st.beat('blade', { text: 'in' })
}

/** The SEGURO tokens fly from the shoe to each seat that gained a use (mine beside my cards). */
export async function grantTokens(st: Stage, seats: number[]): Promise<void> {
  const t = st.t, c = st.c, w = st.w, m = st.model
  const tl = gsap.timeline()
  const from = shoeTop(c)
  seats.forEach((seat, i) => {
    const place = c.placeOf(seat), s = m.seats[place]
    if (!s) return
    s.insurance += 1
    const at = place === 0 ? (s.hands.length > 1 ? c.seguroSplit : c.seguro) : c.places[place]?.token
    if (!at) return
    const size = place === 0 ? 1.5 : 1.1
    const f = { p: [...from] as Vec3, s: size, spin: 0, flip: 0, a: 1 }
    const d = 0.15 + i * 0.12, st0 = { u: 0 }
    tl.call(() => { t.tokenFly.push(f); if (!w.reduced) sample('chip-lay', 0.4) }, undefined, d)
    tl.to(st0, {
      u: 1, duration: 0.6, ease: 'power2.out',
      onUpdate: () => { f.p = [lerp(from[0], at[0], st0.u), 0.02 + Math.sin(st0.u * Math.PI) * 0.8, lerp(from[2], at[1], st0.u)]; f.spin = (1 - st0.u) * 8 },
      onComplete: () => {
        t.tokenFly = t.tokenFly.filter((x) => x !== f)
        t.tokens.push({ place, p: [at[0], 0.02, at[1]], s: size, q: yawQ(0.3 + place), alpha: 1 })
        if (!w.reduced) { burst(w, [at[0], 0.06, at[1]], 8, 'mint', { sp0: 0.2, sp1: 0.8 }); sound('clack', 0.5) }
        st.beat('token', { text: `s${seat}` })
      },
    }, d)
  })
  await st.done(tl)
}

/** A card flies to the cartouche, where it waits for the next round. */
async function toCartouche(st: Stage, key: string): Promise<void> {
  const w = st.w, o = w.cards.get(key)
  if (!o) return
  const R = st.scene.renderer
  const to = st.hooks.cartouche() ?? R.toWorld(R.size.w * 0.38, 30, 0.6)
  const tl = gsap.timeline()
  tl.add(st.moveCard(o, { p: to, q: yawQ(0), s: 0.5, light: 0.4 }, { dur: 0.6, arc: 0.8, ease: 'power2.in' }), 0)
  tl.to(o, { mint: 1, duration: 0.3 }, 0.1)
  tl.to(o, { alpha: 0, duration: 0.2 }, 0.5)
  tl.call(() => {
    if (!w.reduced) { burst(w, to, 18, 'mint', { sp0: 0.3, sp1: 1.2 }); sound('ping', 4) }
    w.cards.delete(key)
    st.hooks.fire()
    st.beat('cartouche')
  }, undefined, 0.62)
  await st.done(tl)
  w.cards.delete(key)
}

/** The cards played since the last view, in the order they were queued: mine leaves my fan, a bot's
 * shows on the stage with its plate first; each flies to the cartouche. */
export async function played(st: Stage, prev: BlackjackView, next: BlackjackView, me: number | null): Promise<void> {
  const fresh = next.events.pending.filter((e) => e.owner !== null && !prev.events.pending.some((x) => sameEvent(x, e)))
  for (const e of fresh) {
    const seat = e.owner!
    st.hooks.live({ kind: 'played', id: e.id, seat })
    if (seat === me) await playedMine(st, prev, next, e.id, seat)
    else await playedBy(st, seat, e.id)
  }
}

/** Which card of my chaos hand left it between two views. */
export function leftHand(prev: BlackjackView, next: BlackjackView): number {
  const before = prev.you?.chaos_hand ?? [], after = next.you?.chaos_hand ?? []
  const j = before.findIndex((x, i) => x !== after[i])
  return j < 0 ? before.length - 1 : j
}

/** My chaos card at j leaves my hand under a key of its own; the fan closes up without it (and the
 * card I had lifted, if any, is no longer lifted). */
export function takeFromHand(st: Stage, j: number, key: string): CardObj | null {
  const w = st.w, o = w.cards.get(chaosKey(j))
  Object.assign(st.t, { open: false, picked: null, ask: null })
  if (!o) return null
  w.cards.delete(o.key)
  o.key = key
  w.cards.set(key, o)
  const m = st.model
  m.myChaos.splice(j, 1)
  for (let k = j; k < m.myChaos.length; k++) {
    const card = w.cards.get(chaosKey(k + 1))
    if (card) { w.cards.delete(card.key); card.key = chaosKey(k); w.cards.set(card.key, card) }
  }
  w.cards.delete(chaosKey(m.myChaos.length))
  return o
}

async function playedMine(st: Stage, prev: BlackjackView, next: BlackjackView, id: string, seat: number): Promise<void> {
  const w = st.w, key = `fly:mine:${id}`
  st.beat('played', { text: `s${seat}`, cards: [id], sig: true })
  if (!takeFromHand(st, leftHand(prev, next), key)) return
  if (!w.reduced) { sound('lens'); sound('whoosh', 0.5, 500, 2200, 0.12) }
  st.relayout(0.3, new Set([key]))
  await toCartouche(st, key)
}

/** I discarded one of my four chaos cards (the match's end, spec §5.10): it scorches where it stands
 * and is gone; the fan closes up without it. */
export async function discarded(st: Stage, prev: BlackjackView, next: BlackjackView): Promise<void> {
  const before = prev.you?.chaos_hand ?? [], after = next.you?.chaos_hand ?? []
  if (after.length >= before.length) return
  const j = leftHand(prev, next), id = before[j]!, w = st.w, key = `burn:mine:${j}`
  st.beat('discarded', { text: String(j), cards: [id], sig: true })
  const o = takeFromHand(st, j, key)
  st.relayout(0.4, new Set([key]))
  if (o) {
    const at = (y: number): Vec3 => [o.p[0], o.p[1] + y, o.p[2]]
    const tl = gsap.timeline()
    tl.to(o, { burn: -1, duration: 0.5 }, 0)
    tl.call(() => { if (!w.reduced) { burst(w, at(0.05), 20, 'ember', { sp1: 1.2 }); burst(w, at(0.05), 10, 'mint', { sp1: 0.9 }); sound('flame', 0.8) } }, undefined, 0)
    tl.to(o, { alpha: 0, duration: 0.4 }, 0.45)
    tl.add(st.moveCard(o, { p: [o.p[0], 0.5, o.p[2] + 0.4], q: [...o.q], s: o.s, light: o.light }, { dur: 0.6, arc: 0 }), 0.3)
    await st.done(tl)
    w.cards.delete(key)
  }
  st.hooks.message(st.words.discarded(id))
}

async function playedBy(st: Stage, seat: number, id: string): Promise<void> {
  const c = st.c, w = st.w, place = c.placeOf(seat), g = c.places[place]
  const o = st.temp(id)
  o.p = g ? [g.tag[0], 0.05, g.tag[1]] : [0, 0.05, 0]
  o.q = downQ(0)
  o.s = 0.6
  o.vis = true
  st.plateSay(place, st.words.plays(id), 0.5)
  const pose = pickPose(c)
  await st.done(st.moveCard(o, { ...pose, s: pose.s * 0.8 }, { dur: 0.5, arc: 0.6, onStart: () => sample('card-slide', 0.5) }))
  st.beat('played', { text: `s${seat}`, cards: [id], sig: false })
  if (!w.reduced) burst(w, [o.p[0], o.p[1] + 0.06, o.p[2]], 10, 'mint', { sp0: 0.2, sp1: 0.9 })
  await st.sleep(0.9)
  await toCartouche(st, o.key)
}

/** The Draft's card comes out of the shoe and stands face up in the crupiê's box, lit in mint. */
export async function stake(st: Stage, id: string): Promise<void> {
  const c = st.c, w = st.w, m = st.model
  m.stake = id
  const o = cardOf(w, STAKE_KEY, id, true)
  o.p = shoeTop(c); o.q = downQ(-0.32); o.s = 0.85; o.vis = true
  st.relayout(0.4, new Set([STAKE_KEY]))
  await st.done(st.moveCard(o, stakePose(c, st.model.ownTurn), { dur: 0.7, arc: 0.8, spin: 2.2, onStart: () => sample('card-slide', 0.5) }))
  st.track(gsap.to(o, { mint: 0.5, duration: 0.5 }))
  st.track(gsap.to(st.t.lights.stake, { k: 0.4, duration: 0.6 }))
  if (!w.reduced) { burst(w, [c.stake[0], 0.1, c.stake[1]], 16, 'mint', { sp0: 0.3, sp1: 1.1 }); sound('chord') }
  st.hooks.message(st.words.draft(id))
  st.hooks.live({ kind: 'stake', id })
  st.beat('stake', { cards: [id] })
  await st.sleep(0.8)
}
