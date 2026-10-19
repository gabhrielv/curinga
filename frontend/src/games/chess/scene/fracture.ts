/** Glass fracture of a piece's sprite: voronoi cells cut from it (the shards), and jagged cracks
 * along their shared borders, each growing from its end nearest the blow. */

import type { Sprite } from '../render/Renderer'
import type { Fracture, FractureCell, FractureLine } from './state'

const rnd = (a = 0, b = 1) => a + Math.random() * (b - a)
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15

type Pt = [number, number]

function clipPoly(poly: Pt[], nx: number, ny: number, c: number): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!, q = poly[(i + 1) % poly.length]!
    const dp = p[0] * nx + p[1] * ny - c, dq = q[0] * nx + q[1] * ny - c
    if (dp <= 0) out.push(p)
    if (dp <= 0 !== dq <= 0) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]) }
  }
  return out
}

export function fracture(spr: Sprite, impact: Pt, nSeeds: number): Fracture {
  const cov = (x: number, y: number) => {
    const i = clamp(Math.floor(x), 0, spr.w - 1), j = clamp(Math.floor(y), 0, spr.h - 1)
    return spr.t0[(j * spr.w + i) * 4 + 3]! / 255
  }
  let x0 = spr.w, x1 = 0, y0 = spr.h, y1 = 0
  for (let j = 0; j < spr.h; j += 2) for (let i = 0; i < spr.w; i += 2) {
    if (spr.t0[(j * spr.w + i) * 4 + 3]! > 40) { x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j) }
  }
  x0 -= 3; y0 -= 3; x1 += 3; y1 += 3
  const w = x1 - x0, h = y1 - y0, big = Math.max(w, h), diag = Math.hypot(w, h)
  const seeds: Pt[] = []
  let guard = 0
  while (seeds.length < nSeeds && guard++ < 3000) {
    let sx: number, sy: number
    if (seeds.length < nSeeds * 0.55) {
      const r = Math.abs(gauss()) * 0.24 * big, a = rnd(0, Math.PI * 2)
      sx = impact[0] + Math.cos(a) * r; sy = impact[1] + Math.sin(a) * r
    } else { sx = rnd(x0, x1); sy = rnd(y0, y1) }
    if (sx < x0 || sx > x1 || sy < y0 || sy > y1 || cov(sx, sy) < 0.3) continue
    if (seeds.some((s) => Math.hypot(s[0] - sx, s[1] - sy) < big * 0.07)) continue
    seeds.push([sx, sy])
  }
  const cells: FractureCell[] = []
  for (let i = 0; i < seeds.length; i++) {
    let poly: Pt[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
    const si = seeds[i]!
    for (let j = 0; j < seeds.length && poly.length >= 3; j++) {
      if (i === j) continue
      const sj = seeds[j]!, nx = sj[0] - si[0], ny = sj[1] - si[1]
      poly = clipPoly(poly, nx, ny, ((si[0] + sj[0]) / 2) * nx + ((si[1] + sj[1]) / 2) * ny)
    }
    if (poly.length < 3) continue
    let cx = 0, cy = 0
    for (const p of poly) { cx += p[0]; cy += p[1] }
    cx /= poly.length; cy /= poly.length
    let c = cov(cx, cy)
    for (const p of poly) c = Math.max(c, cov((p[0] + cx) / 2, (p[1] + cy) / 2))
    if (c < 0.2) continue
    cells.push({ poly, c: [cx, cy] })
  }
  // jagged cracks along the shared borders, each growing from its end nearest the blow
  const lines: FractureLine[] = [], seen = new Set<string>()
  const onBox = (q: Pt) => Math.abs(q[0] - x0) < 0.5 || Math.abs(q[0] - x1) < 0.5 || Math.abs(q[1] - y0) < 0.5 || Math.abs(q[1] - y1) < 0.5
  for (const cell of cells) {
    const P = cell.poly
    for (let k = 0; k < P.length; k++) {
      const a = P[k]!, b = P[(k + 1) % P.length]!
      if (onBox(a) && onBox(b)) continue
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2
      const key = Math.round(mx / 2) + ':' + Math.round(my / 2)
      if (seen.has(key) || cov(mx, my) < 0.5) continue
      seen.add(key)
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 2) continue
      const flip = Math.hypot(a[0] - impact[0], a[1] - impact[1]) > Math.hypot(b[0] - impact[0], b[1] - impact[1])
      const A = flip ? b : a, B = flip ? a : b
      const nx = -(B[1] - A[1]) / len, ny = (B[0] - A[0]) / len
      const base = Math.hypot(A[0] - impact[0], A[1] - impact[1]) / diag
      let pv: Pt = A
      const segs = 5
      for (let s = 1; s <= segs; s++) {
        const t = s / segs, jit = s < segs ? (Math.random() - 0.5) * len * 0.11 : 0
        const q: Pt = [A[0] + (B[0] - A[0]) * t + nx * jit, A[1] + (B[1] - A[1]) * t + ny * jit]
        lines.push({ p0: pv, p1: q, thr: base * 0.9 + (s - 1) * 0.03 + rnd(0, 0.05), w: 1.55 - 0.2 * s - base * 0.6 })
        pv = q
      }
    }
  }
  return { cells, lines }
}
