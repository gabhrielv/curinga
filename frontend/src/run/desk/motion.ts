/** How things move on the desk (DESIGN.md §13): paper slides, stamps fall, a sum is struck through
 * and written over. With reduced motion everything is already where it ends, and no tween runs. */

import { gsap } from 'gsap'
import { prefersReducedMotion } from '../../design/motion'
import type { Rest } from './geometry'
import type { Way } from './leaving'
import { hush, ink, slide } from './sounds'

type Timeline = gsap.core.Timeline

/** A timeline to hand to `play`. */
export const deskTimeline = (): Timeline => gsap.timeline({ paused: true })

/** Plays it to its end; at once when motion is reduced. */
export function play(timeline: Timeline): Promise<void> {
  return new Promise((done) => {
    if (prefersReducedMotion()) {
      timeline.progress(1)
      timeline.kill()
      done()
      return
    }
    timeline.eventCallback('onComplete', () => done())
    timeline.play()
  })
}

/** What a staging moves with. Its promises never settle once it is stopped, so nothing after them runs. */
export interface Stager {
  play: (timeline: Timeline) => Promise<void>
  /** A beat between two movements: none with reduced motion. */
  wait: (seconds: number) => Promise<void>
  /** Time to read what was just said: kept with reduced motion, given up by a tap. */
  read: (seconds: number) => Promise<void>
}

const HURRY_KEYS = new Set(['Enter', ' ', 'Escape'])
const swallow = (event: Event) => { event.stopPropagation(); event.preventDefault() }

/** A scene told step by step, that can be taken to its end at once or stopped where it is. */
function tell(script: (on: Stager) => Promise<void>) {
  let hurried = false, stopped = false
  const running = new Set<Timeline>()
  const never = new Promise<void>(() => {})

  const run = (timeline: Timeline, still: boolean) => {
    if (stopped) { timeline.kill(); return never }
    const played = new Promise<void>((done) => {
      if (hurried || still) { timeline.progress(1); timeline.kill(); done(); return }
      running.add(timeline)
      timeline.eventCallback('onComplete', () => { running.delete(timeline); done() })
      timeline.play()
    })
    return played.then(() => (stopped ? never : undefined))
  }
  const pause = (seconds: number) => gsap.timeline({ paused: true }).to({}, { duration: seconds })
  const told = script({
    play: (timeline) => run(timeline, prefersReducedMotion()),
    wait: (seconds) => run(pause(seconds), prefersReducedMotion()),
    read: (seconds) => run(pause(seconds), false),
  })
  return {
    told,
    hurry: () => { hurried = true; for (const timeline of [...running]) timeline.progress(1) },
    stop: () => { stopped = true; for (const timeline of running) timeline.kill() },
  }
}

/** A scene beside what I am doing: my taps are not its business. Returns what stops it. */
export const aside = (script: (on: Stager) => Promise<void>): (() => void) => tell(script).stop

/** Plays a scene that takes a while, told step by step. A tap or a key takes it to its end at once,
 * in silence, and does nothing else. Returns what stops it where it is. */
export function staged(script: (on: Stager) => Promise<void>): () => void {
  let hurried = false, stopped = false
  const hurry = (event: Event) => {
    if (event instanceof KeyboardEvent && !HURRY_KEYS.has(event.key)) return
    if (event.type === 'pointerdown') {
      // the tap was spent here: its click does not press what the end puts under the finger
      window.addEventListener('click', swallow, { capture: true, once: true })
      window.addEventListener('pointerdown', () => window.removeEventListener('click', swallow, true), { capture: true, once: true })
    } else event.preventDefault()
    if (hurried) return
    hurried = true
    hush(true)
    scene.hurry()
  }
  const deaf = () => {
    window.removeEventListener('pointerdown', hurry, true)
    window.removeEventListener('keydown', hurry, true)
    if (hurried) hush(false)
  }
  window.addEventListener('pointerdown', hurry, true)
  window.addEventListener('keydown', hurry, true)
  const scene = tell(script)
  void scene.told.then(() => { if (!stopped) deaf() })
  return () => {
    if (stopped) return
    stopped = true
    scene.stop()
    deaf()
  }
}

/** A paper comes up from the desk's foot, turning until it lies almost straight. */
export function slideIn(paper: HTMLElement, height: number, turn = 0.5): Promise<void> {
  ink('paper')
  return play(deskTimeline().fromTo(paper,
    { x: 40, y: height * 0.7, rotation: 7 }, { x: 0, y: 0, rotation: turn, duration: 0.52, ease: 'power3.out' }))
}

/** And leaves the way it came, or to the side when another lies under it. */
export function slideOut(paper: HTMLElement, height: number, way: Way = 'down'): Promise<void> {
  slide()
  const to = way === 'down' ? { y: height, rotation: 6 } : { x: -height, rotation: -9 }
  return play(deskTimeline().to(paper, { ...to, duration: 0.34, ease: 'power2.in' }))
}

/** Something comes down hard on a paper. */
export function stamp(mark: HTMLElement): Promise<void> {
  return play(deskTimeline()
    .fromTo(mark, { opacity: 0, scale: 1.5 }, { opacity: 1, scale: 1, duration: 0.14, ease: 'power4.in' })
    .call(() => ink('press')))
}

export function shake(node: HTMLElement, px: number): void {
  if (prefersReducedMotion()) return
  const left = { t: 1 }
  const off = () => (Math.random() - 0.5) * px * left.t
  gsap.to(left, {
    t: 0, duration: 0.34, ease: 'power2.out',
    onUpdate: () => { gsap.set(node, { x: off(), y: off() }) },
    onComplete: () => { gsap.set(node, { x: 0, y: 0 }) },
  })
}

/** What was not chosen: the pen strikes each line through, and then they leave the paper. */
export function strikeOut(lines: HTMLElement[]): Timeline {
  const timeline = deskTimeline()
  lines.forEach((line, i) => {
    timeline.call(() => ink('pen', 0.2), undefined, i * 0.2)
      .to(line, { '--cut': 1, duration: 0.2, ease: 'power1.in' }, i * 0.2)
  })
  return timeline.to(lines, { height: 0, minHeight: 0, paddingTop: 0, paddingBottom: 0, opacity: 0, duration: 0.3, ease: 'power2.inOut' }, '+=0.06')
}

/** A sum runs from one value to another, each written by `put`. */
export function countTo(from: number, to: number, seconds: number, put: (value: number) => void): Timeline {
  const now = { value: from }
  return deskTimeline().to(now, { value: to, duration: seconds, ease: 'power2.out', onUpdate: () => put(Math.round(now.value)), onComplete: () => put(to) })
}

interface Writing {
  /** The pen that writes it, if one is at hand. */
  pen?: HTMLElement | null
  /** What the pen is placed on. */
  host: HTMLElement
}

const span = (text: string) => { const node = document.createElement('span'); node.textContent = text; return node }
const writing = new WeakMap<HTMLElement, Timeline>()

/** A sum: the pen strikes the old one through and writes the new one. `node` holds nothing but the sum. */
export async function write(node: HTMLElement, text: string, { pen, host }: Writing): Promise<void> {
  writing.get(node)?.kill()
  writing.delete(node)
  const was = node.children.length ? (node.lastElementChild!.textContent ?? '') : (node.textContent ?? '')
  if (was === text || prefersReducedMotion()) {
    node.replaceChildren(text)
    return
  }
  const old = span(was), now = span(text)
  old.className = 'desk-struck'
  old.setAttribute('aria-hidden', 'true')
  node.replaceChildren(old, now)
  const at = node.getBoundingClientRect(), on = host.getBoundingClientRect()
  const x = at.left - on.left, y = at.top - on.top, tall = at.height
  const wide = Math.max(20, old.getBoundingClientRect().width), end = now.getBoundingClientRect().width
  gsap.set(now, { clipPath: 'inset(-10% 100% -10% -4%)' })
  const timeline = deskTimeline()
  writing.set(node, timeline)
  timeline.call(() => ink('pen', 0.16), undefined, 0.32)
    .to(old, { '--cut': 1, duration: 0.16, ease: 'power1.in' }, 0.32)
    .to(old, { y: -tall * 0.42, scale: 0.55, opacity: 0, transformOrigin: '0 50%', duration: 0.42, ease: 'power2.out' }, 0.56)
    .call(() => ink('pen', 0.42), undefined, 0.66)
    .to(now, { clipPath: 'inset(-10% -4% -10% -4%)', duration: 0.42, ease: 'none' }, 0.66)
  if (pen) {
    gsap.killTweensOf(pen)
    timeline.to(pen, { x, y: y + tall * 0.55, rotation: 38, duration: 0.32, ease: 'power2.inOut' }, 0)
      .to(pen, { x: x + wide, y: y + tall * 0.45, duration: 0.16, ease: 'power1.in' }, 0.32)
      .to(pen, { x: x + 2, y: y + tall * 0.8, duration: 0.14 }, 0.5)
      .to(pen, { x: x + end, duration: 0.42, ease: 'none' }, 0.66)
      .to(pen, { y: '-=7', duration: 0.07, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.66)
  }
  await play(timeline)
  writing.delete(node)
  node.replaceChildren(text)
}

/** Where the lamp stands over the stage, from its middle, and how wide its light is. */
export interface Light { x: number; y: number; scale: number }

export function moveLamp(lamp: HTMLElement, to: Light, slowly: boolean): void {
  if (slowly && !prefersReducedMotion()) gsap.to(lamp, { ...to, duration: 0.7, ease: 'power2.inOut', overwrite: true })
  else gsap.set(lamp, to)
}

export function layPen(pen: HTMLElement, at: Rest, slowly: boolean): void {
  if (slowly && !prefersReducedMotion()) gsap.to(pen, { ...at, duration: 0.5, ease: 'power3.out', overwrite: true })
  else { gsap.killTweensOf(pen); gsap.set(pen, at) }
}

/** The pen walks to a stop, inking the way behind it; `from` is the map's corner on the stage. */
export function walk(pen: HTMLElement, to: Rest, trail: SVGPathElement | null, from: [number, number]): Promise<void> {
  gsap.killTweensOf(pen)
  if (!trail || prefersReducedMotion()) {
    return play(deskTimeline().to(pen, { ...to, duration: 0.5, ease: 'power2.inOut' }))
  }
  ink('pen', 0.55)
  const long = trail.getTotalLength(), step = { at: 0 }
  const put = () => {
    const nib = trail.getPointAtLength(long * step.at)
    trail.style.strokeDashoffset = String(long * (1 - step.at))
    gsap.set(pen, { x: from[0] + nib.x, y: from[1] + nib.y })
  }
  trail.style.strokeDasharray = String(long)
  put()
  return play(deskTimeline().to(step, { at: 1, duration: 0.6, ease: 'power1.inOut', onUpdate: put }))
}

/** The ledger's cover turns on its spine. */
export function openCover(cover: HTMLElement): Promise<void> {
  ink('paper')
  return play(deskTimeline().fromTo(cover, { rotationY: 0, transformPerspective: 1500 },
    { rotationY: -178, duration: 0.8, ease: 'power2.inOut' }))
}

/** And falls shut, with the weight of all it holds. */
export const shutCover = (cover: HTMLElement): Timeline =>
  deskTimeline().fromTo(cover, { rotationY: -178, transformPerspective: 1500 }, { rotationY: 0, duration: 0.62, ease: 'power2.in' })

/** A new seal flies from the contract it was pressed on to its place on the desk. */
export function land(seal: HTMLElement, from: DOMRect): Timeline {
  const at = seal.getBoundingClientRect(), wide = seal.offsetWidth || 1
  const start = { x: from.left + from.width / 2 - at.left - at.width / 2, y: from.top + from.height / 2 - at.top - at.height / 2, scale: from.width / wide }
  return deskTimeline()
    .set(seal, { zIndex: 11 })
    .fromTo(seal, start, { x: 0, y: 0, scale: 1.25, duration: 0.5, ease: 'power2.inOut' }, 0.08)
    .to(seal, { scale: 1, duration: 0.1, ease: 'power3.in' })
    .set(seal, { clearProps: 'zIndex,transform' })
    .call(() => ink('press'))
}

/** One creditor's ledger leaves to a side and the next comes from the other. */
export function passBy(cover: HTMLElement, way: 1 | -1, width: number, half: 'out' | 'in'): Promise<void> {
  const away = { x: way * width * 1.1, rotation: way * 5 }
  return play(half === 'out'
    ? deskTimeline().to(cover, { x: -away.x, rotation: -away.rotation, duration: 0.26, ease: 'power2.in' })
    : deskTimeline().fromTo(cover, away, { x: 0, rotation: 0, duration: 0.34, ease: 'power3.out' }))
}
