import confetti from 'canvas-confetti'
import { prefersReducedMotion } from './motion'

// Particles are reserved for a handful of moments (DESIGN.md §6). Colors follow the scope
// rules: gold is ceremony, mint + ultraviolet are chaos.

let cannon: confetti.CreateTypes | null = null

/**
 * One full-screen, input-free canvas of our own, created on the first burst. No worker: the
 * library's default instance starts a blob: worker, which a strict CSP (worker-src) blocks.
 */
function fire(options: confetti.Options): void {
  cannon ??= confetti.create(undefined, { useWorker: false, resize: true })
  void cannon(options)
}

export function burstVictory(): void {
  if (prefersReducedMotion()) return
  fire({ particleCount: 120, spread: 80, origin: { y: 0.6 }, colors: ['#ffc000', '#f39c28', '#fbf7ee'] })
}

export function burstChaos(): void {
  if (prefersReducedMotion()) return
  fire({ particleCount: 60, spread: 120, startVelocity: 35, origin: { y: 0.2 }, colors: ['#3cffd0', '#5200ff'] })
}
