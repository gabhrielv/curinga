import { gsap } from 'gsap'
import { MotionPathPlugin } from 'gsap/MotionPathPlugin'
import { Physics2DPlugin } from 'gsap/Physics2DPlugin'
import { CHIP_MIX, chipNode } from '../design/chipArt'
import { fxLayer, type Timeline } from '../rewards/effects'
import type { Denomination } from './pile'

gsap.registerPlugin(MotionPathPlugin, Physics2DPlugin)

/*
 * The table's motion primitives (spec "Mesa de poker: espaço, movimento e vitórias", §4). Every
 * effect draws in the page's clipping fx layer at viewport coordinates, GSAP moves it, and the
 * caller's Timeline removes it: fake timers drive the tests and a skip is one cancel(). Nothing
 * here checks reduced motion; the motion planner never calls these under it.
 */

export interface Point { x: number; y: number }
/** A box at viewport coordinates, by its center. */
export interface Rect extends Point { w: number; h: number }
export type TagTone = 'plain' | 'gold' | 'dim' | 'danger' | 'small'

const GOLD = ['#f3dd92', '#ffd36b', '#fff6d6', '#d4af37']
const jitter = (d: number) => (Math.random() * 2 - 1) * d
const phone = () => typeof window !== 'undefined' && window.innerWidth > 0 && window.innerWidth < 1024
/** Half the particles below the desktop (spec §4.4): a phone draws fewer at once. */
const many = (n: number) => (phone() ? Math.ceil(n / 2) : n)
/** How many more sparks or dust motes fit on the page now: spec §11 allows 60 at once on the desktop, 30 on a phone. */
const room = () => Math.max(0, (phone() ? 30 : 60) - fxLayer().querySelectorAll('.tm-spark, .tm-puff').length)

export function rectOf(el: Element): Rect {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }
}

/** An element in the clipping layer, centered on a point; removed after `ms` or on cancel. */
export function spawn(tl: Timeline, className: string, at: Point, ms: number): HTMLElement {
  const el = document.createElement('div')
  el.className = `tm ${className}`
  el.setAttribute('aria-hidden', 'true')
  fxLayer().appendChild(el)
  gsap.set(el, { xPercent: -50, yPercent: -50, x: at.x, y: at.y })
  let withdraw = () => {}
  const done = () => {
    gsap.killTweensOf(el)
    el.remove()
    withdraw()
  }
  tl.at(ms, done)
  withdraw = tl.onCancel(done)
  return el
}

/**
 * A node the table no longer shows (a folded card, a gathered bet), replayed over the page from
 * where it was. Its layout classes and inline position are neutralized: the holder places it.
 * A node React removed flies as itself; one still in the page is React's (my bet shares its
 * element with my blind's marker on the phone's felt), so only a copy of it flies.
 */
export function ghost(tl: Timeline, node: Element, rect: Rect, ms: number): HTMLElement {
  const holder = spawn(tl, 'tm-ghost', rect, ms)
  holder.style.width = `${rect.w}px`
  holder.style.height = `${rect.h}px`
  const el = (node.isConnected ? node.cloneNode(true) : node) as HTMLElement
  Object.assign(el.style, { position: 'static', left: 'auto', top: 'auto', translate: 'none', transform: 'none', margin: '0', opacity: '1' })
  holder.appendChild(el)
  return holder
}

export interface Flight {
  arc: number
  ms: number
  stagger: number
  delay?: number
  /** Runs as each chip touches down, in order. */
  land?: (i: number) => void
  /** The chip each one is, in turn (the chips it lands as); a mix without. */
  values?: (Denomination | undefined)[]
}

/** Valor chips arcing from one point to another, flipping in the air. Returns when the last one lands (ms). */
export function coins(tl: Timeline, from: Point, to: Point, count: number, f: Flight): number {
  const delay = f.delay ?? 0
  for (let i = 0; i < count; i++) {
    const start = delay + i * f.stagger
    tl.at(start, () => {
      const sx = from.x + jitter(8), sy = from.y + jitter(6), ex = to.x + jitter(2), ey = to.y + jitter(2)
      const c = spawn(tl, 'tm-coin', { x: sx, y: sy }, f.ms + 60)
      c.appendChild(chipNode(f.values?.[i] ?? CHIP_MIX[i % CHIP_MIX.length]!, 22, (i * 47) % 360))
      const mid = { x: (sx + ex) / 2 + jitter(12), y: Math.min(sy, ey) - f.arc + jitter(10) }
      const s = f.ms / 1000
      gsap.timeline()
        .to(c, { motionPath: { path: [{ x: sx, y: sy }, mid, { x: ex, y: ey }], curviness: 1.1 }, duration: s, ease: 'power1.inOut' }, 0)
        // Flat rotationX reads as a coin flipping; a perspective here would stretch it toward the layer's corner,
        // where its untransformed box sits.
        .to(c, { rotationX: 720, duration: s, ease: 'none' }, 0)
        .to(c, { scale: 1.35, duration: s / 2, yoyo: true, repeat: 1, ease: 'sine.out' }, 0)
    })
    tl.at(start + f.ms, () => f.land?.(i))
  }
  return delay + (count - 1) * f.stagger + f.ms
}

/** A ring on the felt, flattened like the table (a knock, a landing bet). */
export function ripple(tl: Timeline, at: Point, scale = 3.2, strong = false): void {
  const e = spawn(tl, strong ? 'tm-ripple tm-ripple-strong' : 'tm-ripple', at, 760)
  gsap.fromTo(e, { scale: 0.5, opacity: 0.95 }, { scale, opacity: 0, duration: strong ? 0.75 : 0.65, ease: 'power2.out' })
}

/** A warm light on the felt (under a bet, a river, a winner). */
export function feltFlash(tl: Timeline, at: Point, size = 1): void {
  const e = spawn(tl, 'tm-flash', at, 700)
  gsap.fromTo(e, { scale: 0.4 * size, opacity: 0.95 }, { scale: 1.5 * size, opacity: 0, duration: 0.65, ease: 'power2.out' })
}

/** Gold sparks thrown up, falling back under gravity. */
export function sparks(tl: Timeline, at: Point, count: number, power = 1, colors = GOLD): void {
  const n = Math.min(many(count), room())
  for (let i = 0; i < n; i++) {
    const p = spawn(tl, 'tm-spark', at, 1000)
    p.style.background = colors[i % colors.length]!
    gsap.to(p, { duration: 0.55 + Math.random() * 0.4, physics2D: { velocity: (140 + Math.random() * 220) * power, angle: -170 + Math.random() * 160, gravity: 900 },
      opacity: 0, scale: 0.2 + Math.random() * 0.4, ease: 'none' })
  }
}

/** A little felt dust where a card lands. */
export function puff(tl: Timeline, at: Point, count = 8): void {
  const n = Math.min(many(count), room())
  for (let i = 0; i < n; i++) {
    const p = spawn(tl, 'tm-puff', { x: at.x + jitter(16), y: at.y + jitter(3) }, 850)
    const left = Math.random() < 0.5
    gsap.to(p, { duration: 0.45 + Math.random() * 0.35, physics2D: { velocity: 30 + Math.random() * 65, angle: left ? 165 + Math.random() * 40 : -25 + Math.random() * 40, gravity: -30 },
      scale: 1.6 + Math.random() * 1.6, opacity: 0, ease: 'none' })
  }
}

/** A number that slams onto the felt, then shrinks away into the bet's pill. Returns its length (ms). */
export function slam(tl: Timeline, at: Point, text: string, size: number, holdMs: number): number {
  const total = 220 + 160 + holdMs + 300
  const e = spawn(tl, 'tm-slam', at, total)
  e.textContent = text
  e.style.fontSize = `${size}px`
  gsap.timeline()
    .fromTo(e, { scale: 3, opacity: 0, filter: 'blur(8px)' }, { scale: 1, opacity: 1, filter: 'blur(0px)', duration: 0.22, ease: 'power4.in' })
    .to(e, { scale: 1.07, duration: 0.08, yoyo: true, repeat: 1 })
    .to(e, { opacity: 0, scale: 0.45, y: at.y + 34, duration: 0.3, delay: holdMs / 1000, ease: 'power2.in' })
  tl.at(220, () => ripple(tl, { x: at.x, y: at.y + size * 0.35 }, 3, true))
  return total
}

/** The pill over a seat that says what it did ("Aumentou para 80"); `still` under reduced motion. */
export function callout(tl: Timeline, at: Point, text: string, tone: TagTone, ms: number, still = false): HTMLElement {
  const e = spawn(tl, `tm-tag tm-tag-${tone}`, at, ms + 400)
  e.textContent = text
  // Kept whole on the screen: a seat at the very edge of a phone gets its pill nudged in.
  const half = e.offsetWidth / 2
  if (half > 0 && window.innerWidth > 0) gsap.set(e, { x: Math.max(half + 6, Math.min(window.innerWidth - half - 6, at.x)) })
  if (still) return e
  gsap.timeline()
    .fromTo(e, { scale: 0.3, opacity: 0, y: at.y + 12 }, { scale: 1, opacity: 1, y: at.y, duration: 0.4, ease: 'back.out(2.6)' })
    .to(e, { opacity: 0, y: at.y - 10, duration: 0.35, delay: Math.max(0, ms / 1000 - 0.4), ease: 'power1.in' })
  return e
}

/** The gold ring of a plate flares once and fades (a bet or raise landed). */
export function flareRing(el: Element): void {
  gsap.fromTo(el, { boxShadow: '0 0 0 5px rgb(243 221 146 / 0.95), 0 3px 0 rgb(0 0 0 / 0.45)' },
    { boxShadow: '0 0 0 0px rgb(243 221 146 / 0), 0 3px 0 rgb(0 0 0 / 0.45)', duration: 0.7, ease: 'power2.out', clearProps: 'boxShadow' })
}

/** A short quake of `el` with GSAP (so it composes with a camera's scale), fading out. */
export function quake(el: Element, px: number, ms: number): void {
  const steps = Math.max(2, Math.round(ms / 40))
  const tl = gsap.timeline()
  for (let i = 0; i < steps; i++) {
    const fade = 1 - i / steps
    tl.to(el, { x: jitter(px) * fade, y: jitter(px) * fade * 0.6, duration: 0.04, ease: 'none' })
  }
  tl.to(el, { x: 0, y: 0, duration: 0.06 })
}

/** Pushes the camera toward a point of `stage` (a scale around it); 1 brings it back. */
export function camera(stage: HTMLElement, at: Point, scale: number, ms: number, ease = 'power2.inOut'): void {
  const r = stage.getBoundingClientRect()
  gsap.to(stage, { scale, transformOrigin: `${at.x - r.left}px ${at.y - r.top}px`, duration: ms / 1000, ease })
}
