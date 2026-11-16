/** My chips in the circle while bets are open (plan decision 8; the mockup's `tossChip`, `updateTosses`,
 * `tossAmount`, `clearBet`, `refundBet` and the undo drag), and the chaos card I lift from my fan. A tap
 * on a tray chip tosses one into my circle, where it lands with a clack, hops and settles; Repetir
 * tosses an amount chip by chip; Limpar, or my pile dragged off the circle, sends them back to my
 * balance. The chips are the HUD's until Apostar sends them: the view that carries my bet takes them
 * over (place.ts `placeModel`). */

import gsap from 'gsap'
import { sample, sound } from '../../kit/audio'
import { lerp, Q, type Vec3 } from '../../kit/render/math'
import { flyChips } from '../../kit/scene/effects'
import type { Den } from '../../kit/scene/piles'
import type { World } from '../../kit/scene/world'
import type { TrayDen } from './layout'
import { DEN_IDX, stackTop, type Table21, type Toss } from './place'
import type { Stage } from './stage'

const PI = Math.PI

/** The chip atlas's cell for a chip of this value (a rest that is not a chip's value shows the nearest below). */
const cellOf = (v: number): number => DEN_IDX[v as Den] ?? (v >= 500 ? 4 : v >= 100 ? 3 : v >= 25 ? 2 : v >= 5 ? 1 : 0)

function tossValue(st: Stage, value: number, delay: number, from: Vec3): void {
  const t = st.t, w = st.w
  t.circle += value
  if (st.fast) { w.piles.bet[0]!.shown += value; return }
  const b = w.geo[0]!.bet
  t.tosses.push({
    d: value, den: cellOf(value), t: -delay, dur: 0.4, p0: [...from], p1: [b[0] + st.rnd(-0.03, 0.03), b[1] + st.rnd(-0.03, 0.03)], h: 0.85,
    pos: [...from], q: Q.id(), spin: [st.rnd(-1, 1), 1, st.rnd(-1, 1)], sv: st.rnd(10, 16), landed: 0,
  })
}

const trayTop = (st: Stage, den: TrayDen): Vec3 => {
  const tr = st.t.tray.find((x) => x.den === den)
  return tr ? [tr.p[0], 0.2, tr.p[1]] : st.balanceTop()
}

/** A chip of the tray into my circle; the tray's chip pops under the finger. */
export function toss(st: Stage, den: TrayDen): void {
  const tr = st.t.tray.find((x) => x.den === den)
  if (tr && !st.fast) gsap.fromTo(tr, { pop: 1 }, { pop: 0, duration: 0.2 })
  tossValue(st, den, 0, trayTop(st, den))
}

/** An amount, chip by chip and the largest first, from the tray (Repetir). */
export function tossAmount(st: Stage, amount: number): void {
  const list: number[] = []
  let rest = amount
  for (const d of [500, 100, 25, 5]) while (rest >= d && list.length < 12) { list.push(d); rest -= d }
  if (rest > 0) list.push(rest)
  const from = trayTop(st, 100)
  list.forEach((v, k) => tossValue(st, v, k * 0.06, from))
}

/** The tossed chips move on: each arcs into my circle, lands with a clack, hops a smaller hop and
 * settles on the stack, which then holds it. */
export function updateTosses(w: World, t: Table21, dt: number): void {
  if (!t.tosses.length) return
  const pile = w.piles.bet[0]!, base = w.geo[0]!.bet
  const out: Toss[] = []
  for (const f of t.tosses) {
    f.t += dt
    if (f.t < 0) { out.push(f); continue }
    const topY = pile.shown > 0 ? stackTop(pile.shown, base)[1] - 0.01 : 0
    if (f.t < f.dur) {
      const u = f.t / f.dur, e = 1 - (1 - u) ** 2
      f.pos = [lerp(f.p0[0], f.p1[0], e), lerp(f.p0[1], topY, u) + Math.sin(u * PI) * f.h, lerp(f.p0[2], f.p1[1], e)]
      f.q = Q.axis(f.spin[0], f.spin[1], f.spin[2], f.t * f.sv)
    } else {
      // chips with weight: a clack as it lands, a hop, a smaller one, then it settles on the stack
      const k = f.t - f.dur
      if (f.landed === 0) { f.landed = 1; sample(f.d >= 500 ? 'chip-lay' : 'chips-collide', 0.5); sound('clack', 0.35) }
      if (f.landed === 1 && k > 0.12) { f.landed = 2; sound('click') }
      f.pos = [f.p1[0], topY + Math.abs(Math.sin(k * 26)) * 0.07 * Math.exp(-k * 10), f.p1[1]]
      f.q = Q.mul(Q.axis(1, 0, 0.3, Math.sin(k * 30) * 0.25 * Math.exp(-k * 12)), Q.axis(0, 1, 0, f.sv))
      if (k > 0.26) { pile.shown += f.d; continue }
    }
    out.push(f)
  }
  t.tosses = out
}

/** Every chip still in the air lands on my circle now. */
function landTosses(st: Stage): void {
  const t = st.t, pile = st.w.piles.bet[0]!
  for (const f of t.tosses) pile.shown += f.d
  t.tosses = []
}

/** Every chip of my circle flies back to my balance (Limpar), or from where my dragged pile was let go. */
export function chipsBack(st: Stage, from?: Vec3): Promise<void> {
  const t = st.t, w = st.w, pile = w.piles.bet[0]!
  landTosses(st)
  const amount = t.circle
  t.circle = 0
  t.dragging = false
  w.dragChips = null
  if (amount <= 0) return Promise.resolve()
  if (from) {
    pile.shown = 0
    return flyChips(w, null, null, amount, { p0: from, p1: st.balanceTop(), max: 8, arc: 0.6, stagger: 0.03 })
  }
  return flyChips(w, { kind: 'bet', place: 0 }, null, pile.shown, { p0: stackTop(pile.shown, w.geo[0]!.bet), p1: st.balanceTop(), max: 10, arc: 0.6, stagger: 0.03 })
}

/** My pile leaves the circle under the finger (the undo drag): its chips follow it. */
export function liftPile(st: Stage, at: Vec3): void {
  landTosses(st)
  st.t.dragging = true
  st.w.piles.bet[0]!.shown = 0
  st.w.dragChips = at
}

export function movePile(st: Stage, at: Vec3): void {
  if (st.t.dragging) st.w.dragChips = at
}

/** The dragged pile is let go: back on my circle (null), or off it, where its chips fly to my balance. */
export function dropPile(st: Stage, at: Vec3 | null): Promise<void> {
  const t = st.t, w = st.w
  if (!t.dragging) return Promise.resolve()
  if (at !== null) return chipsBack(st, at)
  t.dragging = false
  w.dragChips = null
  w.piles.bet[0]!.shown = t.circle
  return Promise.resolve()
}

/** One of my chaos cards rises to the stage, face up (null: it goes back to the fan). */
export function pick(st: Stage, index: number | null): void {
  const t = st.t
  if (t.picked === index) return
  t.picked = index
  if (index !== null && !st.fast) sample('card-slide', 0.45)
  st.relayout(0.35)
}
