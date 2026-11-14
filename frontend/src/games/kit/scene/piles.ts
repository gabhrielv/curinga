/** Clay chips in piles (spec F2 §7.2): an amount broken into chips of 1, 5, 25, 100 and 500, laid
 * as a heap of columns on a hexagonal grid (a seat's stack, the pot) or a short row (a bet). A heap
 * holds at most 7 columns (9 for the pot); past that the columns grow taller. From the mockup. */

import type { Instance } from '../render/frame'
import { mulberry32, Q, type Vec2 } from '../render/math'
import type { Pile, World } from './world'

export type Den = 1 | 5 | 25 | 100 | 500
export const DENS: Den[] = [1, 5, 25, 100, 500]
const DEN_IDX: Record<Den, number> = { 1: 0, 5: 1, 25: 2, 100: 3, 500: 4 }
export type PileStyle = 'stack' | 'bet' | 'pot'
/** A chip's height and its column's footprint radius. */
export const CHIP_STEP = 0.0345
export const COL_R = 0.19

/** The chips an amount is shown with. Stacks and pots mix a few small chips in for looks; a bet is
 * the plainest change. */
export function breakdown(amount: number, style: PileStyle): Record<Den, number> {
  const out: Record<Den, number> = { 1: 0, 5: 0, 25: 0, 100: 0, 500: 0 }
  let rest = Math.max(0, Math.round(amount))
  const take = (d: Den, cap: number) => { const n = Math.max(0, Math.min(cap, Math.floor(rest / d))); out[d] += n; rest -= n * d }
  if (style !== 'bet') {
    take(1, Math.min(10, Math.floor(amount * 0.02)))
    take(5, Math.min(12, Math.floor((amount * 0.05) / 5)))
    take(25, Math.min(style === 'pot' ? 20 : 16, Math.floor((amount * 0.25) / 25)))
  }
  for (const d of [500, 100, 25, 5, 1] as Den[]) {
    if (d === 500 && rest < 1000) continue
    take(d, d === 100 ? (style === 'bet' ? 30 : 24) : 999)
  }
  for (const d of [500, 100, 25, 5, 1] as Den[]) { const n = Math.floor(rest / d); out[d] += n; rest -= n * d }
  return out
}

/** Spots for a heap's columns: a hex grid round the middle, nearest first; never closer than a chip's width. */
const HEX: Vec2[] = (() => {
  const out: Vec2[] = []
  const g = 0.41
  for (let r = -4; r <= 4; r++) for (let q = -4; q <= 4; q++) out.push([(q + r / 2) * g, r * g * 0.866])
  return out.sort((a, b) => Math.hypot(a[0], a[1] * 1.15) - Math.hypot(b[0], b[1] * 1.15) || b[1] - a[1])
})()

export interface PileItems {
  chips: Instance[]
  /** The tallest column's height. */
  height: number
  radius: number
}

/** The chips of a pile at rest, cached on the pile until its amount, place or style changes. */
export function pileItems(pile: Pile, base: Vec2, style: PileStyle, seed: number, along: Vec2, phone: boolean): PileItems {
  const key = `${pile.shown}|${base.join(',')}|${along.join(',')}${style}${phone ? 'p' : 'd'}`
  if (pile.key === key && pile.items) return pile.items
  const rng = mulberry32(seed * 977 + Math.round(pile.shown))
  const b = breakdown(pile.shown, style)
  const chips: Instance[] = []
  const [ax, az] = along
  const px = -az, pz = ax // along the seat's rail, and across it
  let cap = style === 'pot' ? 12 : style === 'bet' ? 10 : phone ? 7 : 10
  if (style !== 'bet') {
    const maxCols = style === 'pot' ? 9 : 7
    while (DENS.reduce((t, d) => t + Math.ceil(b[d] / cap), 0) > maxCols) cap++
  }
  const cols: { d: Den; k: number }[] = []
  for (const d of [500, 100, 25, 5, 1] as Den[]) { let n = b[d]; while (n > 0) { const k = Math.min(cap, n); cols.push({ d, k }); n -= k } }
  const put = (x: number, z: number, c: { d: Den; k: number }) => {
    for (let h = 0; h < c.k; h++) chips.push({ p: [x + (rng() - 0.5) * 0.012, h * CHIP_STEP, z + (rng() - 0.5) * 0.012], q: Q.axis(0, 1, 0, rng() * 6.28), a: [DEN_IDX[c.d], 0, 0, 0] })
  }
  if (style === 'bet') {
    // a bet: a short row along the rail
    const gap = 0.4, perRow = 4, rows = Math.ceil(cols.length / perRow)
    cols.forEach((c, i) => {
      const col = i % perRow, row = Math.floor(i / perRow), inRow = Math.min(perRow, cols.length - row * perRow)
      const off = (col - (inRow - 1) / 2) * gap + (row % 2) * 0.06, across = (row - (rows - 1) / 2) * 0.41
      put(base[0] + ax * off + px * across, base[1] + az * off + pz * across, c)
    })
  } else {
    // a heap: columns packed round the middle, the tallest at the back so the short ones in front never hide them
    const spots = HEX.slice(0, cols.length).sort((a, b2) => (style === 'pot' ? a[1] - b2[1] : b2[1] - a[1]))
    const order = cols.map((_, i) => i).sort((i, j) => cols[j]!.k - cols[i]!.k)
    order.forEach((ci, r) => { const sp = spots[r]!; put(base[0] + sp[0], base[1] + sp[1] + (style === 'pot' ? 0.06 : 0), cols[ci]!) })
  }
  const items: PileItems = {
    chips,
    height: Math.max(0, ...cols.map((c) => c.k)) * CHIP_STEP,
    radius: cols.length ? Math.max(...HEX.slice(0, cols.length).map((h) => Math.hypot(h[0], h[1]))) + 0.2 : 0,
  }
  pile.items = items
  pile.key = key
  return items
}

/** The columns of a pile: each column's middle and its height. */
export function pileColumns(items: PileItems): { x: number; z: number; y: number }[] {
  const cols = new Map<string, { x: number; z: number; y: number }>()
  for (const ch of items.chips) {
    const k = `${Math.round(ch.p[0] * 20)},${Math.round(ch.p[2] * 20)}`
    const c0 = cols.get(k)
    if (!c0 || ch.p[1] > c0.y) cols.set(k, { x: ch.p[0], z: ch.p[2], y: ch.p[1] })
  }
  return [...cols.values()]
}

/** The pile of a kind at a place, as drawn. */
export function pileAt(w: World, kind: PileStyle, place: number) {
  if (kind === 'pot') return pileItems(w.piles.pot, w.fixed.pot, 'pot', 99, [1, 0], w.phone)
  const g = w.geo[place]!
  const along: Vec2 = kind === 'stack' ? (g.stackAlong ?? [g.tx, g.tz]) : (g.betAlong ?? [g.tx, g.tz])
  return kind === 'stack'
    ? pileItems(w.piles.stack[place]!, g.stack, 'stack', place * 7, along, w.phone)
    : pileItems(w.piles.bet[place]!, g.bet, 'bet', place * 7 + 3, along, w.phone)
}
