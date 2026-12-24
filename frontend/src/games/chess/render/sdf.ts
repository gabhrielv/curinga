/** Signed distances the baker's models are built from: the octagonal lathe, a closed profile, the faceted
 * gem, boxes and the smooth union. */

export type V3 = [number, number, number]
export type Sdf = (x: number, y: number, z: number) => number

export const C8 = Math.cos(Math.PI / 8), S8 = Math.sin(Math.PI / 8)
export const R2 = Math.SQRT1_2

// octagonal radius, rotated 22.5 degrees so a ridge faces the camera
export function rho8(x: number, z: number): number {
  const a = x * C8 - z * S8, b = x * S8 + z * C8
  const ax = Math.abs(a), bz = Math.abs(b)
  const d1 = Math.abs(a + b) * R2, d2 = Math.abs(a - b) * R2
  return Math.max(ax, bz, d1, d2)
}

// signed distance to a closed 2D polygon (flat array x0,y0,x1,y1...)
export function sdPoly(px: number, py: number, p: readonly number[]): number {
  const n = p.length >> 1
  let d = (px - p[0]!) ** 2 + (py - p[1]!) ** 2
  let s = 1
  for (let i = 0, j = n - 1; i < n; j = i, i++) {
    const xi = p[2 * i]!, yi = p[2 * i + 1]!, xj = p[2 * j]!, yj = p[2 * j + 1]!
    const ex = xj - xi, ey = yj - yi, wx = px - xi, wy = py - yi
    let t = (wx * ex + wy * ey) / (ex * ex + ey * ey)
    t = t < 0 ? 0 : t > 1 ? 1 : t
    const bx = wx - ex * t, by = wy - ey * t
    const dd = bx * bx + by * by
    if (dd < d) d = dd
    const c1 = py >= yi, c2 = py < yj, c3 = ex * wy > ey * wx
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s
  }
  return s * Math.sqrt(d)
}

// gem: convex polyhedron from icosahedron + dodecahedron directions (32 facets)
const GEM: number[] = (() => {
  const t = (1 + Math.sqrt(5)) / 2, out: number[] = []
  const add = (x: number, y: number, z: number) => { const l = Math.hypot(x, y, z); out.push(x / l, y / l, z / l) }
  for (const [x, y, z] of [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]] as V3[]) add(x, y, z)
  const it = 1 / t
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) add(sx, sy, sz)
  for (const a of [-1, 1]) for (const b of [-1, 1]) { add(0, a * it, b * t); add(a * it, b * t, 0); add(a * t, 0, b * it) }
  // tilt so a facet, not a vertex, meets the lamp
  const r: number[] = [], ca = Math.cos(0.31), sa = Math.sin(0.31)
  for (let i = 0; i < out.length; i += 3) {
    const x = out[i]!, y = out[i + 1]!, z = out[i + 2]!
    r.push(x * ca - z * sa, y, x * sa + z * ca)
  }
  return r
})()
export function gem(x: number, y: number, z: number, cx: number, cy: number, cz: number, r: number, sy = 1): number {
  const qx = x - cx, qy = (y - cy) / sy, qz = z - cz
  let m = -1e9
  for (let i = 0; i < GEM.length; i += 3) {
    const d = qx * GEM[i]! + qy * GEM[i + 1]! + qz * GEM[i + 2]!
    if (d > m) m = d
  }
  return (m - r) * Math.min(1, sy)
}
export function box(x: number, y: number, z: number, cx: number, cy: number, cz: number, hx: number, hy: number, hz: number): number {
  const qx = Math.abs(x - cx) - hx, qy = Math.abs(y - cy) - hy, qz = Math.abs(z - cz) - hz
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0)
  return Math.hypot(ox, oy, oz) + Math.min(Math.max(qx, qy, qz), 0)
}
export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

export function rbox(x: number, y: number, z: number, cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, r: number): number {
  return box(x, y, z, cx, cy, cz, hx - r, hy - r, hz - r) - r
}
