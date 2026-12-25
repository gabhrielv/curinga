/** The 21's collective cards as objects with mint light (spec §5.9; DESIGN.md §12 "The cards on my own
 * turn"), from the approved mockup: one enters in the middle of a round (the Limite móvel's dial clicks
 * a number at a time, the drunk dealer's whisky stands by the shoe, the cursed shoe smokes) and leaves
 * at a round's boundary, and the felt's print burns and reprints with it. Here too: my chaos cards
 * leaving my hand, one discarded at the match's end, and the Draft's card in the crupiê's box. The
 * rules stay the server's: this only stages what the views say. */

import gsap from 'gsap'
import type { BlackjackPlayView, BlackjackView, ChaosEventView } from '../../../net/protocol'
import { sample, sound } from '../../kit/audio'
import type { Vec3 } from '../../kit/render/math'
import { burst } from '../../kit/scene/effects'
import type { CardObj } from '../../kit/scene/world'
import { LABEL } from './labels'
import { COLLECTIVE, EVENT, marksOf, rulesOf } from './model'
import { cardOf, chaosKey, downQ, SHOE_YAW, shoeTop, STAKE_KEY, stakePose } from './place'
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

/** The felt's two lines as the staging has told the table so far. */
export const linesNow = (st: Stage): PrintLines => {
  const m = st.model
  return printLines(m.target, m.threshold, m.drunk, st.words.print)
}

/** A collective card's rule ends: what it stood on the table goes. */
async function eventEnds(st: Stage, e: ChaosEventView): Promise<void> {
  const t = st.t, w = st.w
  st.hooks.live({ kind: 'event', id: e.id, params: e.params, on: false })
  if (e.id === EVENT.moving) await dialTo(st, 21, true)
  if (e.id === EVENT.drunk) st.track(gsap.to(t, { glass: 0, duration: w.reduced ? 0.001 : 0.5, ease: 'power2.in' }))
  if (e.id === EVENT.cursed) { t.curse = false; st.track(gsap.to(t.lights.shoe, { k: 0, duration: 0.6 })) }
}

/** A collective card's rule begins: its object, its light, its sound. `target`: the limit it sets. */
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
}

/** A round's boundary: the rules that end, the felt's print, the Draft's card. `plays`: the cards the
 * round's last move put on the table (the view before does not have them). A new round starts with no
 * card of its own: they are played in the middle of one. */
export async function boundary(st: Stage, prev: BlackjackView, next: BlackjackView, plays: readonly BlackjackPlayView[] = []): Promise<void> {
  const active = [...prev.events.active, ...plays.filter((p) => COLLECTIVE.has(p.id)).map(eventOf)]
  const ended = active.filter((e) => !next.events.active.some((x) => sameEvent(x, e)))
  const m = st.model
  const old = linesNow(st)
  for (const e of ended) await eventEnds(st, e)
  const rules = rulesOf(next, m.me)
  Object.assign(m, {
    target: next.target, threshold: next.dealer_threshold, drunk: drunkIn(next.events.active), moving: next.events.active.some((e) => e.id === EVENT.moving),
    cursed: next.events.active.some((e) => e.id === EVENT.cursed), rules, marks: marksOf(rules, m.seats[0], m.turn),
  })
  await reprint(st, old, linesNow(st))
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

const LINE = ['first', 'second'] as const
/** The felt's print: a changed line burns and the new one reprints (in mint for what a card changed,
 * back in gold once it ends), with embers along it. Reduced motion swaps it. */
export async function reprint(st: Stage, old: PrintLines, lines: PrintLines): Promise<void> {
  const changed = ([0, 1] as const).filter((i) => old[i].text !== lines[i].text || old[i].ink !== lines[i].ink)
  if (!changed.length) return
  st.beat('reprint', { text: changed.map((i) => LINE[i]).join('+') })
  const R = st.scene.renderer, w = st.w
  const before = st.scene.print?.spans ?? [0, 0]
  if (!st.scene.setPrint(lines, true, st.model.rules, st.model.marks) || w.reduced) { R.printMix = 1; return }
  const spans = st.scene.print!.spans
  R.printMix = 0
  const tl = gsap.timeline()
  tl.to(R, { printMix: 1, duration: 1.8, ease: 'power1.inOut' }, 0)
  tl.call(() => sound('flame', 1.7), undefined, 0.05)
  for (const i of changed) {
    // the embers run along whichever line is longer, the old one burning or the new one printing
    const span = Math.max(spans[i], before[i])
    for (const [x, z] of arcPoints(st.c.arcs[i], span, 18)) {
      tl.call(() => burst(w, [x, 0.02, z], 3, 'ember', { sp0: 0.05, sp1: 0.5, up0: 0.2, up1: 0.7, l0: 0.5, l1: 1.1, s0: 0.012, s1: 0.024 }), undefined, 0.15 + st.rnd(0, 1.3))
    }
  }
  await st.done(tl)
  R.printMix = 1
}

/** Which card of my chaos hand left it between two views. */
export function leftHand(prev: BlackjackView, next: BlackjackView): number {
  const before = prev.you?.chaos_hand ?? [], after = next.you?.chaos_hand ?? []
  const j = before.findIndex((x, i) => x !== after[i])
  return j < 0 ? before.length - 1 : j
}

/** My chaos card at j leaves my hand under a key of its own; the others close up without it, and
 * whatever I was reading goes back. */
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

/** I discarded one of my four chaos cards (the match's end, spec §5.10): it scorches where it stands
 * and is gone; the others close up without it. */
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

/** The Draft's card comes out of the shoe and stands face up in the crupiê's box, lit in mint. */
export async function stake(st: Stage, id: string): Promise<void> {
  const c = st.c, w = st.w, m = st.model
  m.stake = id
  const o = cardOf(w, STAKE_KEY, id, true)
  o.p = shoeTop(c); o.q = downQ(SHOE_YAW); o.s = 0.85; o.vis = true
  st.relayout(0.4, new Set([STAKE_KEY]))
  await st.done(st.moveCard(o, stakePose(c), { dur: 0.7, arc: 0.8, spin: 2.2, onStart: () => sample('card-slide', 0.5) }))
  st.track(gsap.to(o, { mint: 0.5, duration: 0.5 }))
  st.track(gsap.to(st.t.lights.stake, { k: 0.4, duration: 0.6 }))
  if (!w.reduced) { burst(w, [c.stake.at[0], 0.1, c.stake.at[1]], 16, 'mint', { sp0: 0.3, sp1: 1.1 }); sound('chord') }
  st.hooks.message(st.words.draft(id))
  st.hooks.live({ kind: 'stake', id })
  st.beat('stake', { cards: [id] })
  await st.sleep(0.8)
}
