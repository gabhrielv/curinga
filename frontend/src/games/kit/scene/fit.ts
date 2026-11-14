/** Footprints on the felt, and which of them touch: every object a table lays down (cards, chip
 * columns, plates, words) as a rectangle or a circle in the felt's plane. Each game lists its own
 * footprints; the overlap test is shared. */

import type { Vec2 } from '../render/math'

export interface Footprint {
  id: string
  kind: string
  t: 'r' | 'c'
  x: number
  z: number
  /** A rectangle's half sizes and its turn (cos, sin). */
  hw: number
  hd: number
  c: number
  s: number
  /** A circle's radius. */
  r: number
}

const corners = (a: Footprint): Vec2[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [a.x + a.c * a.hw * u! - a.s * a.hd * v!, a.z + a.s * a.hw * u! + a.c * a.hd * v!])
function proj(pts: Vec2[], ax: Vec2): Vec2 {
  let mn = Infinity, mx = -Infinity
  for (const p of pts) { const d = p[0] * ax[0] + p[1] * ax[1]; mn = Math.min(mn, d); mx = Math.max(mx, d) }
  return [mn, mx]
}
/** Whether two footprints overlap by more than a hair (separating axes; circles as their own axes). */
function hit(a: Footprint, b: Footprint): boolean {
  if (a.t === 'c' && b.t === 'c') return Math.hypot(a.x - b.x, a.z - b.z) < a.r + b.r - 0.02
  if (a.t === 'c') return hit(b, a)
  if (b.t === 'c') {
    const dx = b.x - a.x, dz = b.z - a.z
    const lx = dx * a.c + dz * a.s, lz = -dx * a.s + dz * a.c
    return Math.hypot(Math.max(Math.abs(lx) - a.hw, 0), Math.max(Math.abs(lz) - a.hd, 0)) < b.r - 0.02
  }
  const ca = corners(a), cb = corners(b)
  for (const ax of [[a.c, a.s], [-a.s, a.c], [b.c, b.s], [-b.s, b.c]] as Vec2[]) {
    const [p0, p1] = proj(ca, ax), [q0, q1] = proj(cb, ax)
    if (p1 < q0 + 0.02 || q1 < p0 + 0.02) return false
  }
  return true
}

/** Every pair of footprints that touch, named. */
export function touching(items: Footprint[]): string[] {
  const out = new Set<string>()
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!, b = items[j]!
      if (a.id === b.id) continue
      if (a.id.startsWith('board:') && b.id.startsWith('board:')) continue
      if (a.id.startsWith('sign') && b.id.startsWith('sign')) continue
      if (hit(a, b)) out.add(`${a.kind} [${a.id}] x ${b.kind} [${b.id}]`)
    }
  }
  return [...out]
}
