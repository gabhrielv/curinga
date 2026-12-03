/** Matter and light on the poker table (DESIGN.md §6, "matéria e luz"), from the approved mockup:
 * chips that fly from pile to pile, particles (sparks, dust, embers, glints, mint flame, smoke),
 * gold leaf that tumbles and lands on the felt (never on a card or in front of a plate), brass
 * letters that slam, the camera's shake, punch and ripples. No screen flash, ever. */

import gsap from 'gsap'
import { sample, sound } from '../audio'
import type { Vec2, Vec3 } from '../render/math'
import { clamp, lerp, Q } from '../render/math'
import { breakdown, type Den, pileAt, type PileStyle } from './piles'
import { type Pile, type StampObj, type World } from './world'

export const rnd = (w: World, a = 0, b = 1): number => a + w.rng() * (b - a)

/* ---------- chips in flight ---------- */
const DEN_IDX: Record<Den, number> = { 1: 0, 5: 1, 25: 2, 100: 3, 500: 4 }

export interface PileRef { kind: PileStyle; place: number }
export const pileOf = (w: World, r: PileRef): Pile => (r.kind === 'pot' ? w.piles.pot : r.kind === 'stack' ? w.piles.stack[r.place]! : w.piles.bet[r.place]!)
/** The top of a pile, where a chip leaves from or lands. */
export function pileTop(w: World, r: PileRef): Vec3 {
  const g = w.geo[r.place]
  const base: Vec2 = r.kind === 'pot' ? w.fixed.pot : r.kind === 'stack' ? g!.stack : g!.bet
  return [base[0], pileAt(w, r.kind, r.place).height + 0.02, base[1]]
}

export interface FlyOptions { max?: number; minN?: number; arc?: number; dur?: number; stagger?: number; spread?: number; spinK?: number; sparks?: boolean; collide?: boolean; p0?: Vec3; p1?: Vec3 }

/** Chips flying from one pile to another (or from/to a point): each takes its value off the source
 * when it leaves and adds it to the target when it lands. Resolves when the last lands. */
export function flyChips(w: World, from: PileRef | null, to: PileRef | null, amount: number, o: FlyOptions = {}): Promise<void> {
  return new Promise((resolve) => {
    if (amount <= 0) { resolve(); return }
    const src = from ? pileOf(w, from) : null, dst = to ? pileOf(w, to) : null
    const b = breakdown(amount, 'bet')
    let list: { d: Den; v: number }[] = []
    for (const d of [500, 100, 25, 5, 1] as Den[]) for (let k = 0; k < b[d]; k++) list.push({ d, v: d })
    const maxN = o.max ?? (w.reduced ? 0 : 14)
    if (list.length > maxN) {
      // more chips than fly: each flyer carries a share, the last the rest
      const n = Math.max(1, maxN), share = Math.floor(amount / n)
      list = list.slice(0, n).map((c, k) => ({ d: c.d, v: k === n - 1 ? amount - share * (n - 1) : share }))
    }
    // a fountain wants many chips in the air: the amount is shared out over more flyers, of mixed colours
    if (o.minN && list.length && list.length < o.minN && !w.reduced) {
      const n = o.minN, share = Math.floor(amount / n), mix: Den[] = [100, 25, 5, 25, 100, 500, 25, 1]
      list = Array.from({ length: n }, (_, k) => ({ d: mix[k % mix.length]!, v: k === n - 1 ? amount - share * (n - 1) : share }))
    }
    if (!list.length || w.reduced || w.instant) {
      if (src) src.shown -= amount
      if (dst) dst.shown += amount
      resolve()
      return
    }
    const p0 = o.p0 ?? (from ? pileTop(w, from) : [0, 0, 0]), p1 = o.p1 ?? (to ? pileTop(w, to) : [0, 0, 0])
    const dist = Math.hypot(p1[0] - p0[0], p1[2] - p0[2])
    const dur = o.dur ?? clamp(0.32 + dist * 0.045, 0.32, 0.7)
    const arc = o.arc ?? 0.35 + dist * 0.12
    const stag = o.stagger ?? 0.045
    let left = list.length
    list.forEach((c, k) => {
      const f = {
        den: DEN_IDX[c.d], v: c.v, t: -k * stag, dur, arc,
        p0: [p0[0] + rnd(w, -0.1, 0.1), p0[1] + rnd(w, 0, 0.05), p0[2] + rnd(w, -0.08, 0.08)] as Vec3,
        p1: [p1[0] + rnd(w, -0.12, 0.12) * (o.spread ?? 1), p1[1], p1[2] + rnd(w, -0.1, 0.1) * (o.spread ?? 1)] as Vec3,
        spin: [rnd(w, -1, 1), rnd(w, 0.2, 1), rnd(w, -1, 1)] as Vec3, spinV: rnd(w, 8, 16) * (o.spinK ?? 1), started: false, src, dst,
        onLand: () => {
          if (dst) dst.shown += c.v
          if (k % 2 === 0 || list.length < 5) sample(c.d === 500 ? 'chip-lay' : o.collide ? 'chips-collide' : 'chips-stack', 0.55)
          if (o.sparks) burst(w, f.p1, 4, 'spark')
          if (--left === 0) resolve()
        },
      }
      w.flyers.push(f)
    })
  })
}

export function updateFlyers(w: World, dt: number): void {
  for (const f of w.flyers) {
    f.t += dt
    if (!f.started && f.t >= 0) { f.started = true; if (f.src) f.src.shown -= f.v }
  }
  const landed = w.flyers.filter((f) => f.t >= f.dur)
  w.flyers = w.flyers.filter((f) => f.t < f.dur)
  for (const f of landed) { if (!f.started && f.src) f.src.shown -= f.v; f.onLand() }
}

/* ---------- particles ---------- */
type BurstKind = 'spark' | 'mint' | 'dust' | 'glint' | 'ember' | 'flame' | 'mintSpark'
interface BurstOptions { col?: Vec3; sp0?: number; sp1?: number; up0?: number; up1?: number; g?: number; l0?: number; l1?: number; s0?: number; s1?: number }
const COLS: Partial<Record<BurstKind, Vec3>> = { spark: [2.4, 1.7, 0.7], mint: [0.4, 2.6, 2.0], dust: [1, 1, 1], glint: [2.4, 2.0, 1.2], ember: [2.6, 0.9, 0.2] }

export function burst(w: World, at: Vec3, n: number, kind: BurstKind, o: BurstOptions = {}): void {
  if (w.reduced) return
  const c = o.col ?? COLS[kind] ?? [1, 1, 1]
  const k = kind === 'spark' || kind === 'mintSpark' ? 1 : kind === 'dust' ? 6 : kind === 'glint' ? 3 : kind === 'flame' ? 7 : 2
  for (let i = 0; i < n; i++) {
    const ang = rnd(w, 0, 6.28), sp = rnd(w, o.sp0 ?? 0.6, o.sp1 ?? 2.6)
    w.parts.push({
      x: at[0] + rnd(w, -0.05, 0.05), y: at[1] + rnd(w, 0, 0.05), z: at[2] + rnd(w, -0.05, 0.05),
      vx: Math.cos(ang) * sp, vy: kind === 'dust' ? rnd(w, 0.15, 0.6) : rnd(w, o.up0 ?? 0.8, o.up1 ?? 2.6), vz: Math.sin(ang) * sp * 0.8,
      g: kind === 'dust' ? -0.05 : kind === 'flame' ? -0.4 : (o.g ?? 4.5), drag: kind === 'dust' ? 2.4 : kind === 'flame' ? 1.2 : 1.6,
      life: rnd(w, o.l0 ?? 0.35, o.l1 ?? 0.9), age: 0, size: rnd(w, o.s0 ?? 0.015, o.s1 ?? 0.035), col: c, kind: k, seed: 0, stretch: k === 1,
    })
  }
}

/** A trail of gold light along an arc from a to b. */
export function arcTrail(w: World, a: Vec3, b: Vec3, h = 0.5, dur = 0.45, col: Vec3 = [1.5, 1.1, 0.42], dens = 1): gsap.core.Tween | null {
  if (w.reduced) return null
  const st = { u: 0 }
  return gsap.to(st, {
    u: 1, duration: dur, ease: 'power1.inOut', onUpdate: () => {
      const u = st.u, x = lerp(a[0], b[0], u), z = lerp(a[2], b[2], u), y = lerp(a[1], b[1], u) + Math.sin(u * Math.PI) * h
      // thicker on the phone, where a card is a thumb wide
      const k0 = w.phone ? 1.9 : 1.2
      for (let k = 0; k < 4 * dens; k++) {
        w.parts.push({ x: x + rnd(w, -0.02, 0.02), y: y + rnd(w, -0.02, 0.02), z, vx: rnd(w, -0.08, 0.08), vy: rnd(w, -0.04, 0.12), vz: rnd(w, -0.08, 0.08), g: 0.2, drag: 3, life: rnd(w, 0.55, 0.95), age: 0, size: rnd(w, 0.026, 0.05) * k0, col, kind: 2, seed: 0 })
      }
    },
  })
}

/** Thin gold rings that rise from a point and widen as they fade. */
export function ringRise(w: World, at: Vec3, n = 2, col: Vec3 = [1.25, 0.95, 0.4], gap = 0.16): void {
  if (w.reduced) return
  for (let k = 0; k < n; k++) gsap.delayedCall(k * gap, () => w.parts.push({ x: at[0], y: at[1], z: at[2], vx: 0, vy: 0.85, vz: 0, g: 0, drag: 0.6, life: 1.0, age: 0, size: 0.2, grow: 0.55, col, kind: 9, seed: 0 }))
}

export function updateParts(w: World, dt: number): void {
  for (const p of w.parts) {
    p.age += dt
    const d = Math.exp(-dt * p.drag)
    p.vx *= d; p.vz *= d; p.vy = p.vy * d - p.g * dt
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt
    if (p.y < 0.003 && p.kind !== 5 && p.kind !== 8) { p.y = 0.003; p.vy *= -0.3 }
  }
  w.parts = w.parts.filter((p) => p.age < p.life)
}

/** Smoke from the cigarette (desktop; none in reduced motion or the light mode). */
export function ambient(w: World, dt: number, light: boolean): void {
  if (w.reduced || light) return
  w.smokeT -= dt
  const tip = w.cigarTip
  if (tip && w.smokeT < 0) {
    w.smokeT = 0.09
    w.parts.push({ x: tip[0], y: tip[1], z: tip[2], vx: rnd(w, -0.015, 0.015), vy: rnd(w, 0.2, 0.28), vz: rnd(w, -0.01, 0.01), g: -0.02, drag: 0.3, life: rnd(w, 4.5, 6), age: 0, size: 0.025, grow: 0.06, col: [0.8, 0, 0], kind: 5, seed: rnd(w, 0, 30) })
  }
}

/* ---------- gold leaf ---------- */
interface LeafOptions { sp0?: number; sp1?: number; up0?: number; up1?: number; wide?: number; flat?: number; zk?: number; size?: number }

export function leafBurst(w: World, at: Vec3, n: number, o: LeafOptions = {}): void {
  if (w.reduced) return
  for (let i = 0; i < n; i++) {
    const ang = rnd(w, 0, 6.28), sp = rnd(w, o.sp0 ?? 1.2, o.sp1 ?? 3.6)
    w.leaves.push({
      p: [at[0] + rnd(w, -0.2, 0.2) * (o.wide ?? 1), at[1] + rnd(w, 0, 0.3), at[2] + rnd(w, -0.2, 0.2) * (o.wide ?? 1)],
      v: [Math.cos(ang) * sp * (o.flat ?? 0.6), rnd(w, o.up0 ?? 2.0, o.up1 ?? 4.6), Math.sin(ang) * sp * (o.flat ?? 0.6) * (o.zk ?? 0.3)],
      q: Q.norm([rnd(w, -1, 1), rnd(w, -1, 1), rnd(w, -1, 1), rnd(w, -1, 1)]), w: [rnd(w, -1, 1), rnd(w, -1, 1), rnd(w, -1, 1)], ws: rnd(w, 4, 11),
      s: rnd(w, 0.07, 0.15) * (o.size ?? 1), life: rnd(w, 5, 8), age: 0, seed: rnd(w, 0, 9), flutter: rnd(w, 0, 6.28), landed: false, fadeAt: null, offT: null, high: false,
    })
  }
  if (w.leaves.length > 700) w.leaves.splice(0, w.leaves.length - 700)
}

/** A fall of leaf over the felt (and from just above it), so no leaf drifts over the plates or the room. */
export function leafRain(w: World, n: number, dur = 3, high = false): void {
  if (w.reduced) return
  for (let i = 0; i < n; i++) {
    const t = rnd(w, 0, 6.283), r = Math.sqrt(rnd(w, 0, 1)) * 0.85
    w.leaves.push({
      p: [Math.cos(t) * r * w.A, high ? rnd(w, 4.5, 8) : rnd(w, 1.8, 3.2), Math.sin(t) * r * w.B * (w.phone ? 0.75 : 0.9)], v: [rnd(w, -0.3, 0.3), rnd(w, -1.2, -0.4), rnd(w, -0.3, 0.3)],
      q: Q.norm([rnd(w, -1, 1), rnd(w, -1, 1), rnd(w, -1, 1), rnd(w, -1, 1)]), w: [rnd(w, -1, 1), rnd(w, -1, 1), rnd(w, -1, 1)], ws: rnd(w, 3, 8),
      s: rnd(w, 0.08, 0.16), life: rnd(w, 7, 10), age: -rnd(w, 0, dur), seed: rnd(w, 0, 9), flutter: rnd(w, 0, 6.28), landed: false, fadeAt: null, offT: null, high,
    })
  }
}

/** Gold leaf over the whole table: a low, wide throw out of the pot that stays over the felt, and a fall from just above it. */
export function leafShower(w: World, n: number): void {
  const c: Vec3 = [w.fixed.pot[0], 0.45, w.fixed.pot[1]]
  leafBurst(w, c, Math.round(n * 0.6), { up0: 1.6, up1: 3.4, sp0: 2.0, sp1: w.phone ? 3.6 : 5.6, flat: 1.0, zk: w.phone ? 1.9 : 0.62 })
  leafRain(w, Math.round(n * 0.5), 1.4)
}

/** The felt that belongs to something: cards, the card box, the felt a seat's plate stands over on screen. */
export function leafBlocked(w: World, x: number, z: number, signsOnly = false): boolean {
  if (!signsOnly) {
    for (const c of w.cards.values()) {
      if (!c.vis || c.alpha < 0.4) continue
      if (Math.abs(x - c.p[0]) < 0.38 * c.s && Math.abs(z - c.p[2]) < 0.52 * c.s) return true
    }
    const b = w.fixed.box
    if (Math.hypot(x - b[0], z - b[1]) < 0.65) return true
  }
  const S = Math.sin((w.elev * Math.PI) / 180)
  for (let i = 0; i < w.geo.length; i++) {
    const g = w.geo[i]!
    if (!w.signs[i]) continue
    if (Math.abs(x - g.sign[0]) < 0.95 && z > g.sign[1] - 0.3 && z < g.sign[1] + 1.2 / S) return true
  }
  return false
}

function floorAt(w: World, x: number, z: number): number {
  const e = w.exp, sq = (a: number, b: number) => Math.pow(Math.abs(a / b), e)
  if (sq(x, w.A) + sq(z, w.B) < 1) return 0.003
  if ((x * x) / (w.A + 0.7) ** 2 + (z * z) / (w.B + 0.7) ** 2 < 1) return 0.22
  if ((x * x) / (w.A + 1.02) ** 2 + (z * z) / (w.B + 1.02) ** 2 < 1) return 0.072
  return -7
}

export function updateLeaves(w: World, dt: number): void {
  const cotan = Math.cos((w.elev * Math.PI) / 180) / Math.sin((w.elev * Math.PI) / 180)
  for (const l of w.leaves) {
    l.age += dt
    if (l.age < 0 || l.landed) continue
    l.v[1] -= 3.2 * dt
    const drag = Math.exp(-dt * 2.6)
    l.v[0] *= drag; l.v[2] *= drag; l.v[1] *= l.v[1] < 0 ? Math.exp(-dt * 3.4) : drag
    l.v[1] = Math.max(l.v[1], -1.25)
    const fl = Math.sin(l.age * 5 + l.flutter) * 0.5
    l.p = [l.p[0] + (l.v[0] + fl) * dt, l.p[1] + l.v[1] * dt, l.p[2] + (l.v[2] + Math.cos(l.age * 4 + l.flutter) * 0.3) * dt]
    l.q = Q.norm(Q.mul(Q.axis(l.w[0], l.w[1], l.w[2], l.ws * dt), l.q))
    const fy = floorAt(w, l.p[0], l.p[2])
    if (l.offT === null && !l.high && l.age > 0.2) {
      // a leaf that leaves the felt on screen, or drifts in front of a plate, fades out
      const zs = l.p[2] + l.p[1] * cotan
      const q = Math.pow(Math.abs(l.p[0] / w.A), w.exp) + Math.pow(Math.abs(zs / w.B), w.exp)
      if (q > 0.92 || leafBlocked(w, l.p[0], zs, true)) { l.offT = l.age; l.life = Math.min(l.life, l.age + 0.25); l.fadeAt = l.age }
    }
    if (l.p[1] <= fy && fy > -1) {
      l.p[1] = fy + 0.002
      l.landed = true
      l.life = Math.min(l.life, l.age + 1.4)
      l.q = Q.mul(Q.axis(0, 1, 0, rnd(w, 0, 6.28)), Q.axis(1, 0, 0, rnd(w, -0.12, 0.12)))
      // a leaf never rests on a card, the box or in front of a seat's plate: it vanishes as it touches
      if (leafBlocked(w, l.p[0], l.p[2])) { l.fadeAt = l.age; l.life = Math.min(l.life, l.age + 0.35) }
    }
  }
  w.leaves = w.leaves.filter((l) => l.age < l.life && l.p[1] > -2)
}

/* ---------- the camera ---------- */
export function shake(w: World, tr: number): void { if (!w.reduced) w.fx.trauma = Math.min(1, w.fx.trauma + tr) }
export function punch(w: World, z = 0.05, d = 0.35): void {
  if (w.reduced) return
  gsap.fromTo(w.fx, { punch: z }, { punch: 0, duration: d, ease: 'power2.out' })
}
/** A ripple of the image from a point on the table. */
export function wave(w: World, at: Vec3, toScreen: (x: number, y: number, z: number) => Vec2, k = 1): void {
  if (w.reduced) return
  const [x, y] = toScreen(at[0], at[1], at[2])
  const r = { x, y, r: 0, a: 0.9 * k }
  w.waves.push(r)
  gsap.to(r, { r: 520 * Math.min(1.4, k), a: 0, duration: 0.85, ease: 'power2.out', onComplete: () => { w.waves = w.waves.filter((v) => v !== r) } })
}
/** A freeze of a few frames on an impact. */
export function hitstop(w: World, ms = 70): void {
  if (w.reduced) return
  w.timeScale = 0.05
  gsap.delayedCall(ms / 1000, () => { w.timeScale = 1 })
}

/* ---------- brass letters ---------- */
export interface StampOptions {
  at: Vec3; size?: number; rot?: number; tilt?: number; hold?: number; drop?: number; danger?: boolean; cere?: boolean; quiet?: boolean; wave?: boolean; flat?: boolean
  /** The brass turns chaos mint (0 to 1). */
  mint?: number
  /** A mint line across the word, its drawn length (0 to 1). */
  strike?: number
}

/** A word in cast brass drops onto the table, slams with dust and a light run on its bevel, holds, and leaves. */
export function stamp(w: World, make: (text: string) => { aspect: number; dispose(): void }, toScreen: (x: number, y: number, z: number) => Vec2, text: string, o: StampOptions): gsap.core.Timeline {
  const st = make(text)
  const at = o.at
  const s: StampObj = {
    text, stamp: st, y0: at[1], aspect: st.aspect, p: [at[0], at[1] + (w.reduced ? 0 : 1.6), at[2]], size: o.size ?? 0.55, alpha: 0, k: 0,
    rot: o.rot ?? 0, tilt: o.tilt ?? 0.32, danger: o.danger ? 1 : 0, cere: o.cere ? 1 : 0, sq: 0, flat: o.flat ?? false,
    mint: o.mint ?? 0, strike: o.strike ?? 0,
  }
  w.stamps.push(s)
  const tl = gsap.timeline()
  const big = o.size ?? 0.55
  const drop = o.drop ?? 0.22
  if (w.reduced) {
    tl.set(s, { alpha: 1, k: 1 }).to(s, { alpha: 0, duration: 0.3, delay: o.hold ?? 1.2 })
  } else {
    tl.to(s, { alpha: 1, duration: 0.06 }, 0)
    tl.to(s.p, { 1: at[1], duration: drop, ease: 'power3.in' }, 0)
    tl.call(() => {
      sound('stamp', clamp(big / 0.6, 0.6, 1.8))
      shake(w, clamp(big * 0.32, 0.08, 0.5))
      if (!o.quiet) burst(w, [at[0], 0.02, at[2] - 0.1], Math.round(6 + big * 10), 'dust', { sp0: 0.3, sp1: 1.2, l0: 0.4, l1: 0.9, s0: 0.035, s1: 0.09 })
      if (o.wave) wave(w, at, toScreen, big)
    }, undefined, drop)
    tl.fromTo(s, { sq: 0.22 }, { sq: 0, duration: 0.35, ease: 'elastic.out(1.1, 0.35)' }, drop)
    tl.to(s, { k: 1, duration: 0.7, ease: 'power1.inOut' }, drop + 0.05)
    tl.to(s, { alpha: 0, duration: 0.35, ease: 'power1.in' }, drop + (o.hold ?? 1.0))
    tl.to(s.p, { 1: at[1] + 0.5, duration: 0.35, ease: 'power1.in' }, drop + (o.hold ?? 1.0))
  }
  tl.call(() => { w.stamps = w.stamps.filter((x) => x !== s); st.dispose() })
  return tl
}
