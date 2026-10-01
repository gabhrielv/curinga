import confetti from 'canvas-confetti'
import { prefersReducedMotion } from './motion'

// Particles are reserved for a handful of moments (DESIGN.md §6). Colors follow the scope
// rules: gold is ceremony, mint + ultraviolet are chaos.

let cannon: confetti.CreateTypes | null | undefined

/**
 * One full-screen, input-free canvas of our own, created on the first burst. No worker: the
 * library's default instance starts a blob: worker, which a strict CSP (worker-src) blocks.
 * Without a 2D canvas (old browsers, jsdom) there are simply no particles.
 */
function fire(options: confetti.Options): void {
  if (cannon === undefined) {
    const canDraw = document.createElement('canvas').getContext('2d') !== null
    cannon = canDraw ? confetti.create(undefined, { useWorker: false, resize: true }) : null
  }
  if (cannon) void cannon(options)
}

/** The final burst of the match victory (spec §5.4). */
export function burstVictory(): void {
  if (prefersReducedMotion()) return
  fire({ particleCount: 160, spread: 120, startVelocity: 45, origin: { x: 0.5, y: 0.5 }, colors: ['#ffc000', '#fff1b8', '#d4af37'] })
}

/** One drop of the confetti rain over the victory screen; call it every ~50 ms while it rains. */
export function rainDrop(): void {
  if (prefersReducedMotion()) return
  fire({
    particleCount: 6, angle: 90, spread: 160, startVelocity: 18, origin: { x: Math.random(), y: -0.05 }, gravity: 0.9,
    colors: ['#ffc000', '#fff1b8', '#d4af37', '#6b1020'], ticks: 260,
  })
}

export function burstChaos(): void {
  if (prefersReducedMotion()) return
  fire({ particleCount: 60, spread: 120, startVelocity: 35, origin: { y: 0.2 }, colors: ['#3cffd0', '#5200ff'] })
}

/** Gold confetti for a tier 2 (power 2) or tier 3 (power 3) win, from where the balance is. */
export function burstGold(power: number, origin: { x: number; y: number }): void {
  if (prefersReducedMotion()) return
  fire({
    particleCount: 40 * power, spread: 70 + power * 15, startVelocity: 25 + power * 6, origin,
    colors: ['#ffc000', '#f3dd92', '#fff1b8', '#d4af37'], scalar: 0.9, ticks: 140,
  })
}
