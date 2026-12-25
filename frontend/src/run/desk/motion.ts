/** How things move on the desk (DESIGN.md §13): paper slides, stamps fall, a sum is struck through
 * and written over. With reduced motion everything is already where it ends, and no tween runs. */

import { gsap } from 'gsap'
import { prefersReducedMotion } from '../../design/motion'
import type { Rest } from './geometry'
import { ink, slide } from './sounds'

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

/** A paper comes up from the desk's foot, turning until it lies almost straight. */
export function slideIn(paper: HTMLElement, height: number, turn = 0.5): Promise<void> {
  ink('paper')
  return play(deskTimeline().fromTo(paper,
    { x: 40, y: height * 0.7, rotation: 7 }, { x: 0, y: 0, rotation: turn, duration: 0.52, ease: 'power3.out' }))
}

/** And leaves the way it came, or to the side when another lies under it. */
export function slideOut(paper: HTMLElement, height: number, way: 'down' | 'side' = 'down'): Promise<void> {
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

/** One creditor's ledger leaves to a side and the next comes from the other. */
export function passBy(cover: HTMLElement, way: 1 | -1, width: number, half: 'out' | 'in'): Promise<void> {
  const away = { x: way * width * 1.1, rotation: way * 5 }
  return play(half === 'out'
    ? deskTimeline().to(cover, { x: -away.x, rotation: -away.rotation, duration: 0.26, ease: 'power2.in' })
    : deskTimeline().fromTo(cover, away, { x: 0, rotation: 0, duration: 0.34, ease: 'power3.out' }))
}
