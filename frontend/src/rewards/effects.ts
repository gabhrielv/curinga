import { burstGold } from '../design/effects'
import { CHIP_MIX, chipNode } from '../design/chipArt'
import { prefersReducedMotion } from '../design/motion'
import { tick } from '../audio/sfx'

/**
 * A cancellable run of timeouts. Every reward effect schedules its steps and its cleanup here, so
 * skipping a staging is one `cancel()` and fake timers drive the tests. `Element.animate` draws the
 * motion when it exists (jsdom has none); the timeouts own the timing either way.
 */
export class Timeline {
  // A step is forgotten once it has run, and a cleanup once it is withdrawn: a timeline that lives
  // as long as a table holds only what is still to come.
  private timers = new Set<ReturnType<typeof setTimeout>>()
  private cleanups = new Set<() => void>()

  /** Runs `run` in `ms` from now: a step scheduled inside another step counts from that step. */
  at(ms: number, run: () => void): void {
    const id = setTimeout(() => {
      this.timers.delete(id)
      run()
    }, ms)
    this.timers.add(id)
  }

  /** Runs on cancel; effects use it to remove what they added to the page. Returns its withdrawal. */
  onCancel(cleanup: () => void): () => void {
    this.cleanups.add(cleanup)
    return () => {
      this.cleanups.delete(cleanup)
    }
  }

  /** What it still holds: steps to come and cleanups not withdrawn. */
  get size(): number {
    return this.timers.size + this.cleanups.size
  }

  cancel(): void {
    this.timers.forEach(clearTimeout)
    this.timers.clear()
    const cleanups = [...this.cleanups]
    this.cleanups.clear()
    cleanups.forEach((cleanup) => cleanup())
  }
}

const reduced = () => prefersReducedMotion()

/**
 * The one screen-sized, fixed layer every flying effect draws in. It clips: a chip, a spark or a
 * stamp that starts large near an edge never widens the page (no side scroll at 360 px, where a
 * phone counts transformed fixed elements in the page width).
 */
export function fxLayer(): HTMLElement {
  let layer = document.querySelector<HTMLElement>('body > .reward-fx-layer')
  if (!layer) {
    layer = document.createElement('div')
    layer.className = 'reward-fx-layer'
    layer.setAttribute('aria-hidden', 'true')
    document.body.appendChild(layer)
  }
  return layer
}

function transient(tl: Timeline, parent: Element, el: HTMLElement, ms: number): void {
  parent.appendChild(el)
  tl.at(ms, () => el.remove())
  tl.onCancel(() => el.remove())
}

/** A word or amount that jumps in with overshoot and floats away (spec §5.3). Static under reduced motion. */
export function pop(tl: Timeline, host: Element, text: string, opts: { top: number; size: number; delay?: number }): void {
  const delay = opts.delay ?? 0
  const el = document.createElement('div')
  el.className = 'reward-pop'
  el.textContent = text
  el.setAttribute('aria-hidden', 'true')
  el.style.top = `${opts.top}px`
  el.style.fontSize = `${opts.size}px`
  if (!reduced()) {
    el.animate?.([
      { transform: 'scale(0) rotate(-8deg)', opacity: 0 },
      { transform: 'scale(1.45) rotate(4deg)', opacity: 1, offset: 0.25 },
      { transform: 'scale(.92) rotate(-2deg)', offset: 0.4 },
      { transform: 'scale(1.05) rotate(1deg)', offset: 0.55 },
      { transform: 'scale(1) rotate(0)', opacity: 1, offset: 0.8 },
      { transform: 'scale(1) translateY(-24px)', opacity: 0 },
    ], { duration: 1500, delay, easing: 'ease-out', fill: 'both' })
  }
  transient(tl, host, el, delay + 1500)
}

/** Valor chips arcing from the hand to the balance stack, drawn in a fixed layer so no stage clips them. */
export function flyChips(tl: Timeline, from: Element | null, to: Element | null, count: number, delay: number): void {
  if (reduced() || !to || count === 0) return
  const target = to.getBoundingClientRect()
  const source = (from ?? to).getBoundingClientRect()
  const tx = target.left + target.width / 2 - 15
  const ty = target.top + 6
  for (let i = 0; i < count; i++) {
    const chip = document.createElement('div')
    chip.className = 'reward-chip'
    chip.setAttribute('aria-hidden', 'true')
    chip.appendChild(chipNode(CHIP_MIX[i % CHIP_MIX.length]!, 30, (i * 47) % 360))
    const sx = source.left + source.width / 2 - 15 + (Math.random() * 60 - 30)
    const sy = source.top + source.height / 2 - 15 + (Math.random() * 30 - 15)
    chip.style.left = `${sx}px`
    chip.style.top = `${sy}px`
    const mx = (sx + tx) / 2 + (Math.random() * 80 - 40)
    const my = Math.min(sy, ty) - 60 - Math.random() * 60
    chip.animate?.([
      { transform: 'translate(0,0) scale(.4)', opacity: 0 },
      { transform: `translate(${mx - sx}px, ${my - sy}px) scale(1.1) rotate(180deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(${tx - sx}px, ${ty - sy}px) scale(.9) rotate(360deg)`, opacity: 1, offset: 0.92 },
      { transform: `translate(${tx - sx}px, ${ty - sy}px) scale(.9)`, opacity: 0 },
    ], { duration: 700, delay: delay + i * 70, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' })
    transient(tl, fxLayer(), chip, delay + i * 70 + 700)
  }
}

/**
 * Counts `el` from one amount to another with rising ticks and shaking digits; `intensity` 0 is a
 * quiet count (a loss), 1 to 3 the win tiers. `done` runs at the end, or at once under reduced motion.
 */
export function countUp(tl: Timeline, el: HTMLElement | null, opts: {
  from: number; to: number; ms: number; intensity: number; delay: number; format: (n: number) => string
  aura?: HTMLElement | null; done: () => void
}): void {
  const { from, to, ms, intensity, delay, format, aura, done } = opts
  if (!el || reduced()) {
    tl.at(delay, done)
    return
  }
  const steps = Math.min(40, Math.max(6, Math.round(Math.abs(to - from) / 10)))
  if (intensity > 0) {
    const peak = Math.min(1, 0.25 + intensity * 0.25)
    aura?.animate?.([{ opacity: 0 }, { opacity: peak, offset: 0.3 }, { opacity: peak, offset: 0.85 }, { opacity: 0 }], { duration: ms + 600, delay, fill: 'both' })
  }
  for (let step = 1; step <= steps; step++) {
    tl.at(delay + (ms * step) / steps, () => {
      const eased = 1 - (1 - step / steps) ** 2
      el.textContent = format(Math.round(from + (to - from) * eased))
      if (intensity === 0) return
      tick(step, steps)
      const jitter = intensity * 2.2
      el.animate?.([
        { transform: `translate(${(Math.random() - 0.5) * jitter}px, ${(Math.random() - 0.5) * jitter}px) scale(${1 + 0.06 * intensity})` },
        { transform: 'none' },
      ], { duration: 90 })
    })
  }
  tl.at(delay + ms, () => {
    el.textContent = format(to)
    if (intensity > 0) {
      el.animate?.([{ transform: `scale(${1.25 + 0.1 * intensity})`, color: '#fffbe6' }, { transform: 'scale(1)' }],
        { duration: 380, easing: 'cubic-bezier(.3,1.6,.5,1)' })
    }
    done()
  })
}

/** A short shake of `el` (the stage on a tier 3 win, my seat on a bust). */
export function shake(tl: Timeline, el: Element | null, px: number, ms: number, delay = 0): void {
  if (!el || reduced()) return
  tl.at(delay, () => {
    el.animate?.([
      { transform: 'none' },
      { transform: `translate(${-0.3 * px}px, 0)`, offset: 0.1 },
      { transform: `translate(${0.6 * px}px, ${0.3 * px}px)`, offset: 0.2 },
      { transform: `translate(${-px}px, ${-0.4 * px}px)`, offset: 0.3 },
      { transform: `translate(${px}px, ${0.4 * px}px)`, offset: 0.4 },
      { transform: `translate(${-px}px, ${-0.4 * px}px)`, offset: 0.5 },
      { transform: `translate(${px}px, ${0.4 * px}px)`, offset: 0.6 },
      { transform: `translate(${-px}px, ${-0.4 * px}px)`, offset: 0.7 },
      { transform: `translate(${0.6 * px}px, ${0.3 * px}px)`, offset: 0.8 },
      { transform: `translate(${-0.3 * px}px, 0)`, offset: 0.9 },
      { transform: 'none' },
    ], { duration: ms, easing: 'cubic-bezier(.36,.07,.19,.97)' })
  })
}

/** Restarts a one-shot CSS animation class (`go` on the fan sweep, the chaos gleam, the hand cheer). */
export function flashClass(tl: Timeline, el: Element | null, className: string, ms: number, delay = 0): void {
  if (!el || reduced()) return
  tl.at(delay, () => {
    el.classList.remove(className)
    void (el as HTMLElement).offsetWidth
    el.classList.add(className)
  })
  tl.at(delay + ms, () => el.classList.remove(className))
  tl.onCancel(() => el.classList.remove(className))
}

/** The warm flash behind a tier 3 win. */
export function flash(tl: Timeline, host: Element, delay = 0): void {
  if (reduced()) return
  tl.at(delay, () => {
    const el = document.createElement('div')
    el.className = 'reward-flash'
    el.setAttribute('aria-hidden', 'true')
    transient(tl, host, el, 1400)
  })
}

/** Gold confetti from the balance plaque. */
export function burst(tl: Timeline, power: number, from: Element | null, delay: number): void {
  if (reduced() || typeof window === 'undefined') return
  tl.at(delay, () => {
    const rect = from?.getBoundingClientRect()
    const origin = rect && window.innerWidth > 0
      ? { x: (rect.left + rect.width / 2) / window.innerWidth, y: rect.top / window.innerHeight }
      : { x: 0.5, y: 0.7 }
    burstGold(power, origin)
  })
}
