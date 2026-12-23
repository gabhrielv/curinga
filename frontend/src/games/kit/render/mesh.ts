/** Geometry for the poker table and everything on it, from the approved `poker-motor` mockup.
 * One vertex format: position, normal, uv, material id (9 floats). The engine's uber-shader
 * switches on the material:
 * 0 felt · 1 brass · 2 leather · 3 rosewood · 4 card face · 5 card back · 6 chip face · 7 chip edge
 * 9 gold edge · 10 ivory · 11 black lacquer · 12 bordeaux lacquer · 13 medallion portrait
 * 14 engraved plate · 15 onyx · 17 ember · 18 carpet · 20 chaos card back · 21 sand · 22 ebony
 * 23 gold leaf · 24 stamp · 25 paper · 26 lit tip · 27 ash · 28 white silk · 35 the net's silk · 36 mint silk;
 * transparent: 30 glass · 31 whisky · 32 ice · 33 lens. */

import { norm2, Q, type Quat, TAU, type Vec2, type Vec3 } from './math'

export const MAT = {
  felt: 0, brass: 1, leather: 2, wood: 3, face: 4, back: 5, chipFace: 6, chipEdge: 7, goldEdge: 9, ivory: 10,
  lacquer: 11, bordeaux: 12, portrait: 13, plate: 14, onyx: 15, ember: 17, carpet: 18, chaosBack: 20, sand: 21,
  ebony: 22, leaf: 23, stamp: 24, paper: 25, emberTip: 26, ash: 27, silk: 28, mirror: 29, glass: 30, whisky: 31, ice: 32, lens: 33,
  crushed: 34, netSilk: 35, mintSilk: 36,
} as const

export interface MeshData {
  /** Interleaved: x, y, z, nx, ny, nz, u, v, material. */
  data: Float32Array
  idx: Uint16Array | Uint32Array
  count: number
  big: boolean
}

/** A mesh builder. */
export class MB {
  d: number[] = []
  ix: number[] = []
  n = 0
  v(p: Vec3, n: Vec3, uv: Vec2, m: number): number {
    this.d.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], m)
    return this.n++
  }
  t(a: number, b: number, c: number): void { this.ix.push(a, b, c) }
  q(a: number, b: number, c: number, d: number): void { this.ix.push(a, b, c, a, c, d) }
  /** Merges another builder, turned by a quaternion and moved by an offset. */
  add(o: MB, q: Quat = Q.id(), off: Vec3 = [0, 0, 0]): this {
    const base = this.n
    for (let i = 0; i < o.n; i++) {
      const k = i * 9
      const p = Q.rot(q, [o.d[k]!, o.d[k + 1]!, o.d[k + 2]!])
      const n = Q.rot(q, [o.d[k + 3]!, o.d[k + 4]!, o.d[k + 5]!])
      this.v([p[0] + off[0], p[1] + off[1], p[2] + off[2]], n, [o.d[k + 6]!, o.d[k + 7]!], o.d[k + 8]!)
    }
    for (const i of o.ix) this.ix.push(i + base)
    return this
  }
  out(): MeshData {
    const big = this.n > 65535
    return { data: new Float32Array(this.d), idx: big ? new Uint32Array(this.ix) : new Uint16Array(this.ix), count: this.ix.length, big }
  }
}

interface Run {
  pts: Vec2[]
  mat: number
  /** uv from the plane (a disc's face): the width the uv spans; otherwise along and around. */
  planar?: number
  flip?: boolean
}

/** A lathe around the y axis. Each run's points go bottom-outer upward then inward, so the outward
 * normal is the path's tangent turned clockwise. */
export function lathe(runs: Run[], seg = 48, mb = new MB()): MB {
  for (const run of runs) {
    const P = run.pts
    const base = mb.n
    const L = [0]
    for (let i = 1; i < P.length; i++) L.push(L[i - 1]! + Math.hypot(P[i]![0] - P[i - 1]![0], P[i]![1] - P[i - 1]![1]))
    const total = L[L.length - 1] || 1
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(i - 1, 0)]!
      const b = P[Math.min(i + 1, P.length - 1)]!
      let [nr, ny] = norm2(b[1] - a[1], -(b[0] - a[0]))
      if (run.flip) { nr = -nr; ny = -ny }
      for (let s = 0; s <= seg; s++) {
        const ang = (s / seg) * TAU
        const c = Math.cos(ang)
        const sn = Math.sin(ang)
        const r = P[i]![0]
        const uv: Vec2 = run.planar ? [0.5 + (r * c) / run.planar, 0.5 - (r * sn) / run.planar] : [s / seg, L[i]! / total]
        mb.v([r * c, P[i]![1], r * sn], [nr * c, ny, nr * sn], uv, run.mat)
      }
    }
    for (let i = 0; i < P.length - 1; i++) {
      for (let s = 0; s < seg; s++) {
        const a = base + i * (seg + 1) + s
        const c = a + seg + 1
        mb.q(a, a + 1, c + 1, c)
      }
    }
  }
  return mb
}

/** A closed outline in the xz plane (counter-clockwise seen from above) pushed up to height h: a
 * top face (a fan), side walls, an optional bevel. `uvTop` maps (x, z) to uv. */
export function extrude(outline: Vec2[], h: number, topMat: number, sideMat: number, uvTop: (x: number, z: number) => Vec2, mb = new MB(), y0 = 0, bevel = 0): MB {
  const n = outline.length
  const cx = outline.reduce((s, p) => s + p[0], 0) / n
  const cz = outline.reduce((s, p) => s + p[1], 0) / n
  const top = h + y0
  const c0 = mb.v([cx, top, cz], [0, 1, 0], uvTop(cx, cz), topMat)
  const ring = outline.map((p, i) => {
    const pn = outline[(i + 1) % n]!
    const pp = outline[(i - 1 + n) % n]!
    const [tx, tz] = norm2(pn[0] - pp[0], pn[1] - pp[1])
    const nx = tz
    const nz = -tx // outward for a counter-clockwise outline (z toward the far side)
    return { p, nx, nz, ix: p[0] - nx * bevel, iz: p[1] - nz * bevel }
  })
  const topIdx = ring.map((r) => mb.v([r.ix, top, r.iz], [0, 1, 0], uvTop(r.ix, r.iz), topMat))
  for (let i = 0; i < n; i++) mb.t(c0, topIdx[i]!, topIdx[(i + 1) % n]!)
  let upper = top
  if (bevel > 0) {
    const a = ring.map((r) => mb.v([r.ix, top, r.iz], [r.nx * 0.7, 0.7, r.nz * 0.7], [0, 0], sideMat))
    const b = ring.map((r) => mb.v([r.p[0], top - bevel, r.p[1]], [r.nx * 0.7, 0.7, r.nz * 0.7], [0, 0], sideMat))
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; mb.q(a[i]!, a[j]!, b[j]!, b[i]!) }
    upper = top - bevel
  }
  let acc = 0
  const sTop: number[] = []
  const sBot: number[] = []
  ring.forEach((r, i) => {
    if (i > 0) acc += Math.hypot(r.p[0] - ring[i - 1]!.p[0], r.p[1] - ring[i - 1]!.p[1])
    sTop.push(mb.v([r.p[0], upper, r.p[1]], [r.nx, 0, r.nz], [acc, 1], sideMat))
    sBot.push(mb.v([r.p[0], y0, r.p[1]], [r.nx, 0, r.nz], [acc, 0], sideMat))
  })
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; mb.q(sTop[i]!, sTop[j]!, sBot[j]!, sBot[i]!) }
  return mb
}

export function roundRect(w: number, d: number, r: number, segs = 6): Vec2[] {
  const pts: Vec2[] = []
  const hw = w / 2 - r
  const hd = d / 2 - r
  const corners: Vec3[] = [[hw, -hd, -Math.PI / 2], [hw, hd, 0], [-hw, hd, Math.PI / 2], [-hw, -hd, Math.PI]]
  for (const [cx, cz, a0] of corners) {
    for (let i = 0; i <= segs; i++) {
      const a = a0 + (i / segs) * (Math.PI / 2)
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r])
    }
  }
  return pts
}

type Face = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right'

export function box(w: number, h: number, d: number, mat: number, mb = new MB(), off: Vec3 = [0, 0, 0], mats: Partial<Record<Face, number>> | null = null): MB {
  const x = w / 2
  const z = d / 2
  const faces: [Vec3, Vec3[], Face][] = [
    [[0, 1, 0], [[-x, h, -z], [x, h, -z], [x, h, z], [-x, h, z]], 'top'],
    [[0, -1, 0], [[-x, 0, z], [x, 0, z], [x, 0, -z], [-x, 0, -z]], 'bottom'],
    [[0, 0, -1], [[-x, 0, -z], [x, 0, -z], [x, h, -z], [-x, h, -z]], 'front'],
    [[0, 0, 1], [[x, 0, z], [-x, 0, z], [-x, h, z], [x, h, z]], 'back'],
    [[-1, 0, 0], [[-x, 0, z], [-x, 0, -z], [-x, h, -z], [-x, h, z]], 'left'],
    [[1, 0, 0], [[x, 0, -z], [x, 0, z], [x, h, z], [x, h, -z]], 'right'],
  ]
  const uvs: Vec2[] = [[0, 1], [1, 1], [1, 0], [0, 0]]
  for (const [n, ps, name] of faces) {
    const m = mats?.[name] ?? mat
    const id = ps.map((p, i) => mb.v([p[0] + off[0], p[1] + off[1], p[2] + off[2]], n, uvs[i]!, m))
    mb.q(id[0]!, id[1]!, id[2]!, id[3]!)
  }
  return mb
}

/* ---------- the table ---------- */
/** A point of |x/A|^n + |z/B|^n = 1 and its outward normal. */
export function superPt(A: number, B: number, n: number, t: number): { p: Vec2; nx: number; nz: number } {
  const c = Math.cos(t)
  const sn = Math.sin(t)
  const e = 2 / n
  const x = A * Math.sign(c) * Math.pow(Math.abs(c), e)
  const z = B * Math.sign(sn) * Math.pow(Math.abs(sn), e)
  const gx = (Math.sign(x) * Math.pow(Math.abs(x / A), n - 1)) / A
  const gz = (Math.sign(z) * Math.pow(Math.abs(z / B), n - 1)) / B
  const [nx, nz] = gx === 0 && gz === 0 ? [c, sn] : norm2(gx, gz)
  return { p: [x, z], nx, nz }
}

/** The felt (semi-axes A on x and B on z, exponent n: 2 an oval, more a rounded rectangle) with the
 * brass filet, the padded leather rail and the rosewood band swept along its edge. */
export function tableMesh(A: number, B: number, n = 2): MB {
  const mb = new MB()
  const N = n > 2 ? 720 : 360
  const E: { p: Vec2; nx: number; nz: number; s: number }[] = []
  let s = 0
  for (let i = 0; i <= N; i++) {
    const { p, nx, nz } = superPt(A, B, n, (i / N) * TAU)
    if (i > 0) s += Math.hypot(p[0] - E[i - 1]!.p[0], p[1] - E[i - 1]!.p[1])
    E.push({ p, nx, nz, s })
  }
  // the felt: rings toward the edge so the lamp's falloff stays smooth
  const rings = [0, 0.18, 0.36, 0.52, 0.66, 0.78, 0.88, 0.95, 1]
  const c0 = mb.v([0, 0, 0], [0, 1, 0], [0, 0], MAT.felt)
  let prev: number[] | null = null
  for (const r of rings.slice(1)) {
    const row: number[] = []
    for (let i = 0; i <= N; i += 2) row.push(mb.v([E[i]!.p[0] * r, 0, E[i]!.p[1] * r], [0, 1, 0], [E[i]!.p[0] * r, E[i]!.p[1] * r], MAT.felt))
    if (!prev) for (let i = 0; i < row.length - 1; i++) mb.t(c0, row[i]!, row[i + 1]!)
    else for (let i = 0; i < row.length - 1; i++) mb.q(prev[i]!, prev[i + 1]!, row[i + 1]!, row[i]!)
    prev = row
  }
  // the profile, felt edge outward (offset, y); each run its own material with smooth normals inside it
  const cushion: Vec2[] = []
  const o0 = 0.072
  const o1 = 0.7
  const cc = (o0 + o1) / 2
  const hw = (o1 - o0) / 2
  for (let k = 0; k <= 26; k++) {
    const u = -1 + (2 * k) / 26
    const sh = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.6)), 0.55)
    const base = 0.032 + (u + 1) * 0.5 * 0.02
    cushion.push([cc + u * hw, base + 0.21 * sh + 0.012 * (1 - u) * sh])
  }
  const runs: { mat: number; pts: Vec2[]; stitch?: boolean; apron?: boolean }[] = [
    { mat: MAT.brass, pts: [[0, -0.002], [0, 0.03], [0.004, 0.044], [0.016, 0.054], [0.034, 0.057], [0.052, 0.052], [0.064, 0.04], [0.07, 0.03]] },
    { mat: MAT.leather, pts: cushion, stitch: true },
    { mat: MAT.wood, pts: [[0.7, 0.05], [0.72, 0.062], [0.8, 0.068], [0.92, 0.07], [0.985, 0.066], [1.01, 0.05], [1.02, 0.03], [1.022, 0.0]] },
    { mat: MAT.wood, pts: [[1.022, 0.0], [1.022, -0.3], [1.02, -0.52], [1.0, -0.56]], apron: true },
  ]
  for (const run of runs) {
    const P = run.pts
    const base = mb.n
    const L = [0]
    for (let i = 1; i < P.length; i++) L.push(L[i - 1]! + Math.hypot(P[i]![0] - P[i - 1]![0], P[i]![1] - P[i - 1]![1]))
    const total = L[L.length - 1]!
    for (let k = 0; k < P.length; k++) {
      const a = P[Math.max(k - 1, 0)]!
      const b = P[Math.min(k + 1, P.length - 1)]!
      const [no, ny] = norm2(-(b[1] - a[1]), b[0] - a[0])
      for (let i = 0; i <= N; i++) {
        const e = E[i]!
        const x = e.p[0] + e.nx * P[k]![0]
        const z = e.p[1] + e.nz * P[k]![0]
        // uv: x = arc length along the rail, y = position across the profile (0..1 inside the run)
        mb.v([x, P[k]![1], z], [e.nx * no, ny, e.nz * no], [e.s, L[k]! / total + (run.stitch ? 0 : run.apron ? 2 : 1)], run.mat)
      }
    }
    for (let k = 0; k < P.length - 1; k++) {
      for (let i = 0; i < N; i++) {
        const a = base + k * (N + 1) + i
        const c = a + N + 1
        mb.q(a, a + 1, c + 1, c)
      }
    }
  }
  return mb
}

export function floorMesh(): MB {
  const mb = new MB()
  const y = -6.5
  const R = 60
  const a = mb.v([-R, y, -R], [0, 1, 0], [-R, -R], MAT.carpet)
  const b = mb.v([R, y, -R], [0, 1, 0], [R, -R], MAT.carpet)
  const c = mb.v([R, y, R], [0, 1, 0], [R, R], MAT.carpet)
  const d = mb.v([-R, y, R], [0, 1, 0], [-R, R], MAT.carpet)
  mb.q(a, b, c, d)
  return mb
}

/* ---------- cards ---------- */
export const CARD_W = 0.62
export const CARD_H = 0.87
export function cardMesh(): MB {
  const mb = new MB()
  const nx = 8
  const nz = 10
  const th = 0.0035
  for (const side of [1, -1]) {
    const base = mb.n
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const u = i / nx
        const v = j / nz
        // the back is seen from below: mirror u so its art reads the right way when the card is turned over
        mb.v([(u - 0.5) * CARD_W, side * th, (0.5 - v) * CARD_H], [0, side, 0], side > 0 ? [u, v] : [1 - u, v], side > 0 ? MAT.face : MAT.back)
      }
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = base + j * (nx + 1) + i
        mb.q(a, a + 1, a + nx + 2, a + nx + 1)
      }
    }
  }
  return mb
}

/* ---------- chips and discs ---------- */
export const CHIP_R = 0.19
export const CHIP_H = 0.034
export function discMesh(r: number, h: number, topMat: number, sideMat: number, seg = 48, bev = 0.006): MB {
  return lathe([
    { mat: sideMat, pts: [[r - bev, 0], [r - bev * 0.3, bev * 0.3], [r, bev], [r, h - bev], [r - bev * 0.3, h - bev * 0.3], [r - bev, h]] },
    { mat: topMat, pts: [[r - bev, h], [0, h]], planar: 2 * (r - bev) * (r / (r - bev)) },
    { mat: topMat, pts: [[0, 0], [r - bev, 0]], planar: 2 * r },
  ], seg)
}
export const chipMesh = (): MB => discMesh(CHIP_R, CHIP_H, MAT.chipFace, MAT.chipEdge, 36, 0.007)

/* ---------- the seat's brass medallion (built lying flat, turned to face the camera by its instance) ---------- */
export function medallionMesh(): MB {
  return lathe([
    { mat: MAT.brass, pts: [[0.4, 0], [0.405, 0.03], [0.39, 0.058], [0.36, 0.068], [0.33, 0.06], [0.315, 0.045], [0.305, 0.03]] },
    { mat: MAT.portrait, pts: [[0.305, 0.03], [0, 0.03]], planar: 0.61 },
  ], 64)
}
/** The brass name plate set into the leather. */
export const PLATE_W = 1.6
export const PLATE_D = 0.4
export function plateMesh(): MB {
  return extrude(roundRect(PLATE_W, PLATE_D, 0.03, 4), 0.03, MAT.plate, MAT.brass, (x, z) => [x / PLATE_W + 0.5, 0.5 - z / PLATE_D], new MB(), 0, 0.008)
}

/* ---------- the dealer's card box: black lacquer with brass, the deck's top card showing ---------- */
export function cardBoxMesh(): MB {
  const mb = new MB()
  const W = 0.8
  const D = 1.06
  const H = 0.3
  const wall = 0.07
  box(W, H, wall, MAT.lacquer, mb, [0, 0, -D / 2 + wall / 2])
  box(W, H, wall, MAT.lacquer, mb, [0, 0, D / 2 - wall / 2])
  box(wall, H, D - 2 * wall, MAT.lacquer, mb, [-W / 2 + wall / 2, 0, 0])
  box(wall, H, D - 2 * wall, MAT.lacquer, mb, [W / 2 - wall / 2, 0, 0])
  box(W - 2 * wall, 0.03, D - 2 * wall, MAT.lacquer, mb, [0, 0, 0])
  // a brass band round the foot and a thin brass line at mid height
  box(W + 0.012, 0.035, D + 0.012, MAT.brass, mb, [0, 0, 0])
  const y = H * 0.5
  box(W + 0.01, 0.03, 0.01, MAT.brass, mb, [0, y, -D / 2 - 0.004])
  box(W + 0.01, 0.03, 0.01, MAT.brass, mb, [0, y, D / 2 + 0.004])
  box(0.01, 0.03, D + 0.01, MAT.brass, mb, [-W / 2 - 0.004, y, 0])
  box(0.01, 0.03, D + 0.01, MAT.brass, mb, [W / 2 + 0.004, y, 0])
  // brass caps on the four top edges and the corners
  box(W + 0.01, 0.018, 0.035, MAT.brass, mb, [0, H, -D / 2 + 0.017])
  box(W + 0.01, 0.018, 0.035, MAT.brass, mb, [0, H, D / 2 - 0.017])
  box(0.035, 0.018, D, MAT.brass, mb, [-W / 2 + 0.017, H, 0])
  box(0.035, 0.018, D, MAT.brass, mb, [W / 2 - 0.017, H, 0])
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.09, H + 0.02, 0.09, MAT.brass, mb, [sx * (W / 2 - 0.035), -0.002, sz * (D / 2 - 0.035)])
  // the deck inside: card backs stacked to just under the rim
  box(CARD_W + 0.01, 0.2, CARD_H + 0.01, MAT.ivory, mb, [0, 0.03, 0], { top: MAT.back })
  return mb
}

/* ---------- the hourglass: brass frame, glass bulbs (transparent), sand ---------- */
export function hourglassFrame(): MB {
  const mb = new MB()
  const H = 0.62
  const R = 0.2
  lathe([{ mat: MAT.brass, pts: [[R, 0], [R + 0.01, 0.02], [R, 0.045], [0.0, 0.045]] }], 40, mb)
  mb.add(lathe([{ mat: MAT.brass, pts: [[0, H - 0.045], [R, H - 0.045], [R + 0.01, H - 0.022], [R, H], [0, H]] }], 40))
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU + 0.5
    const col = lathe([{ mat: MAT.brass, pts: [[0.018, 0.04], [0.022, 0.08], [0.016, 0.2], [0.02, 0.31], [0.016, 0.42], [0.022, 0.54], [0.018, 0.58]] }], 12)
    mb.add(col, Q.id(), [Math.cos(a) * (R - 0.03), 0, Math.sin(a) * (R - 0.03)])
  }
  return mb
}
export function hourglassGlass(): MB {
  const pts: Vec2[] = []
  for (let k = 0; k <= 24; k++) {
    const y = 0.05 + (k / 24) * 0.52
    const u = (y - 0.31) / 0.26
    const r = 0.022 + 0.13 * Math.pow(Math.sin(Math.min(1, Math.abs(u)) * Math.PI * 0.5), 0.8) * (1 - 0.35 * Math.pow(Math.abs(u), 6))
    pts.push([r, y])
  }
  return lathe([{ mat: MAT.glass, pts }], 40)
}
/** A unit cone of sand (base radius 1, height 1), scaled by its instance: a pile (up) or a funnel. */
export function sandCone(up: boolean): MB {
  return up
    ? lathe([{ mat: MAT.sand, pts: [[1, 0], [0.0, 1]] }, { mat: MAT.sand, pts: [[0, 0], [1, 0]] }], 24)
    : lathe([{ mat: MAT.sand, pts: [[0, 0], [1, 1]] }, { mat: MAT.sand, pts: [[1, 1], [0, 1]] }], 24)
}

/* ---------- the whisky tumbler, ice and liquid ---------- */
/** A lathe whose wall is cut into flat panels: each panel has one normal across its width, so it flashes as a facet. */
export function facetLathe(pts: Vec2[], n: number, mat: number, mb = new MB(), twist = 0): MB {
  for (let s = 0; s < n; s++) {
    const a0 = (s / n) * TAU + twist
    const a1 = ((s + 1) / n) * TAU + twist
    const am = (a0 + a1) / 2
    for (let i = 0; i < pts.length - 1; i++) {
      const [r0, y0] = pts[i]!
      const [r1, y1] = pts[i + 1]!
      const [nr, ny] = norm2(y1 - y0, -(r1 - r0))
      const N: Vec3 = [nr * Math.cos(am), ny, nr * Math.sin(am)]
      const k = mb.n
      mb.v([r0 * Math.cos(a0), y0, r0 * Math.sin(a0)], N, [s / n, y0], mat)
      mb.v([r0 * Math.cos(a1), y0, r0 * Math.sin(a1)], N, [(s + 1) / n, y0], mat)
      mb.v([r1 * Math.cos(a1), y1, r1 * Math.sin(a1)], N, [(s + 1) / n, y1], mat)
      mb.v([r1 * Math.cos(a0), y1, r1 * Math.sin(a0)], N, [s / n, y1], mat)
      mb.q(k, k + 1, k + 2, k + 3)
    }
  }
  return mb
}
/** An old fashioned glass: a heavy base, the lower wall cut in fourteen flat panels, a smooth thin rim. */
export function tumblerMesh(): MB {
  const mb = new MB()
  lathe([
    { mat: MAT.glass, pts: [[0, 0], [0.24, 0], [0.258, 0.008], [0.268, 0.03]] },
    { mat: MAT.glass, pts: [[0.272, 0.36], [0.276, 0.58], [0.274, 0.6], [0.262, 0.606], [0.252, 0.6], [0.247, 0.56], [0.24, 0.19], [0.226, 0.168], [0.16, 0.158], [0, 0.156]] },
  ], 48, mb)
  facetLathe([[0.268, 0.03], [0.262, 0.12], [0.262, 0.26], [0.27, 0.34], [0.272, 0.36]], 14, MAT.glass, mb)
  return mb
}
export const whiskyMesh = (): MB => lathe([{ mat: MAT.whisky, pts: [[0.236, 0.165], [0.24, 0.33], [0.236, 0.336], [0, 0.338]] }], 40)
export const iceMesh = (): MB => extrude(roundRect(0.16, 0.16, 0.035, 3), 0.15, MAT.ice, MAT.ice, (x, z) => [x, z], new MB(), -0.075, 0.025)

/* ---------- the ashtray and a cigarette in a long deco holder ---------- */
export function ashtrayMesh(): MB {
  return lathe([
    { mat: MAT.onyx, pts: [[0.38, 0], [0.47, 0.02], [0.5, 0.06], [0.5, 0.11], [0.48, 0.135], [0.44, 0.14], [0.4, 0.125], [0.36, 0.07], [0.3, 0.05], [0, 0.05]] },
  ], 64)
}
/** Along +x from the lit end (x = 0) to the mouthpiece. */
export function cigaretteMesh(): MB {
  const r = 0.017
  const parts = lathe([
    { mat: MAT.emberTip, pts: [[0, 0], [r * 0.7, 0.002], [r * 0.95, 0.008], [r, 0.014]] },
    { mat: MAT.ash, pts: [[r, 0.014], [r * 1.04, 0.03], [r * 0.98, 0.045], [r * 1.02, 0.062]] },
    { mat: MAT.paper, pts: [[r * 1.02, 0.062], [r, 0.07], [r, 0.4]] },
    { mat: MAT.brass, pts: [[r, 0.4], [0.022, 0.402], [0.023, 0.42], [0.021, 0.435]] },
    { mat: MAT.ebony, pts: [[0.021, 0.435], [0.019, 0.6], [0.0165, 0.8], [0.015, 0.94]] },
    { mat: MAT.brass, pts: [[0.015, 0.94], [0.018, 0.945], [0.018, 0.965], [0.015, 0.97]] },
    { mat: MAT.ebony, pts: [[0.015, 0.97], [0.013, 1.02], [0.008, 1.05], [0, 1.052]] },
  ], 20)
  return new MB().add(parts, Q.axis(0, 0, 1, -Math.PI / 2))
}

/* ---------- the side tables for the glass and the ashtray ---------- */
export function sideTableMesh(): MB {
  return lathe([
    { mat: MAT.wood, pts: [[0.14, -6.5], [0.18, -6.3], [0.1, -5.0], [0.09, -1.2], [0.14, -0.22]] },
    { mat: MAT.brass, pts: [[0.76, -0.1], [0.79, -0.07], [0.8, -0.03], [0.79, 0.0]] },
    { mat: MAT.wood, pts: [[0.79, 0.0], [0.76, 0.01], [0, 0.01]] },
    { mat: MAT.wood, pts: [[0.14, -0.22], [0.76, -0.1]] },
  ], 64)
}

/* ---------- the spy's loupe: a brass ring, a lens, an ebony handle ---------- */
export function loupeMesh(): MB {
  const mb = new MB()
  const R = 0.3
  lathe([{ mat: MAT.brass, pts: [[R - 0.03, 0.0], [R + 0.03, 0.0], [R + 0.045, 0.03], [R + 0.03, 0.06], [R - 0.03, 0.06], [R - 0.045, 0.03], [R - 0.03, 0.0]] }], 56, mb)
  const handle = lathe([{ mat: MAT.brass, pts: [[0.03, 0], [0.034, 0.08]] }, { mat: MAT.ebony, pts: [[0.034, 0.08], [0.04, 0.22], [0.036, 0.42], [0.025, 0.47], [0, 0.48]] }], 16)
  mb.add(handle, Q.axis(0, 0, 1, -Math.PI / 2), [R + 0.03, 0.03, 0])
  return mb
}
export const lensMesh = (): MB => lathe([{ mat: MAT.lens, pts: [[0.28, 0.022], [0.15, 0.04], [0, 0.044]] }, { mat: MAT.lens, pts: [[0, 0.016], [0.15, 0.02], [0.28, 0.022]] }], 48)

/** A unit square in the xz plane (a stamp's letters). */
export function quadMesh(mat: number): MB {
  const mb = new MB()
  const a = mb.v([-0.5, 0, -0.5], [0, 1, 0], [0, 1], mat)
  const b = mb.v([0.5, 0, -0.5], [0, 1, 0], [1, 1], mat)
  const c = mb.v([0.5, 0, 0.5], [0, 1, 0], [1, 0], mat)
  const d = mb.v([-0.5, 0, 0.5], [0, 1, 0], [0, 0], mat)
  mb.q(a, b, c, d)
  return mb
}
/** A gold leaf: a slightly irregular quad. */
export function leafMesh(): MB {
  const mb = new MB()
  const s = 0.5
  const a = mb.v([-s, 0, -s * 0.8], [0, 1, 0], [0, 0], MAT.leaf)
  const b = mb.v([s, 0, -s], [0, 1, 0], [1, 0], MAT.leaf)
  const c = mb.v([s * 0.85, 0, s], [0, 1, 0], [1, 1], MAT.leaf)
  const d = mb.v([-s, 0, s * 0.9], [0, 1, 0], [0, 1], MAT.leaf)
  mb.q(a, b, c, d)
  return mb
}

/* ---------- the 21's wave 1 chaos objects: a champagne bucket, a white flag, a brass blade, a peek mirror, a bell ---------- */

/** Rodada de gala: a small brass champagne coupe by the hand it pays (the wine in it is the whisky's
 * mesh, scaled). */
export function coupeMesh(): MB {
  return lathe([{ mat: MAT.brass, pts: [[0, 0], [0.12, 0], [0.13, 0.012], [0.06, 0.03], [0.022, 0.05], [0.02, 0.2], [0.05, 0.23], [0.16, 0.27], [0.215, 0.33], [0.225, 0.37], [0.212, 0.372], [0.2, 0.34], [0.14, 0.29], [0, 0.26]] }], 44)
}

/** Rodada de gala: a brass bucket with a rolled rim and two ring handles, crushed ice to just under the
 * rim, the bottle leaning out of it (black lacquer, gold foil). */
export function bucketMesh(): MB {
  const mb = new MB()
  lathe([
    { mat: MAT.brass, pts: [[0, 0], [0.2, 0], [0.215, 0.012], [0.235, 0.12], [0.27, 0.4], [0.285, 0.43], [0.3, 0.445], [0.29, 0.46], [0.275, 0.455]] },
    { mat: MAT.brass, flip: true, pts: [[0.265, 0.45], [0.25, 0.38], [0.205, 0.06], [0, 0.05]] },
    { mat: MAT.crushed, pts: [[0.255, 0.395], [0.18, 0.41], [0.08, 0.42], [0, 0.425]] },
  ], 48, mb)
  for (const sx of [-1, 1]) {
    const ring = lathe([{ mat: MAT.brass, pts: [[0.05, -0.012], [0.062, 0], [0.05, 0.012], [0.038, 0], [0.05, -0.012]] }], 20)
    mb.add(ring, Q.axis(0, 0, 1, Math.PI / 2), [sx * 0.29, 0.36, 0])
  }
  const bottle = lathe([
    { mat: MAT.lacquer, pts: [[0, 0], [0.085, 0], [0.095, 0.03], [0.095, 0.38], [0.07, 0.5], [0.04, 0.56], [0.036, 0.6]] },
    { mat: MAT.goldEdge, pts: [[0.036, 0.6], [0.042, 0.66], [0.04, 0.76], [0.03, 0.78], [0, 0.785]] },
  ], 28)
  mb.add(bottle, Q.mul(Q.axis(0, 1, 0, 0.5), Q.axis(0, 0, 1, -0.62)), [-0.04, 0.06, 0.02])
  return mb
}

/** Bandeira branca: a small brass foot, a staff leaning so the camera from above sees the silk, a finial. */
export function flagStaffMesh(): MB {
  const mb = new MB()
  lathe([{ mat: MAT.brass, pts: [[0, 0], [0.1, 0], [0.105, 0.012], [0.08, 0.03], [0.03, 0.04], [0.02, 0.06], [0, 0.062]] }], 36, mb)
  const staff = lathe([{ mat: MAT.brass, pts: [[0.014, 0], [0.012, 0.8], [0, 0.8]] }], 14)
  const tip = lathe([{ mat: MAT.brass, pts: [[0, -0.03], [0.022, -0.02], [0.03, 0.01], [0.022, 0.035], [0, 0.05]] }], 18)
  const q = Q.axis(0, 0, 1, FLAG_A)   // leaning toward -x
  mb.add(staff, q, [0, 0.05, 0]); mb.add(tip, q, Q.rot(q, [0, 0.85, 0]))
  return mb
}

const FLAG_A = 0.9, FLAG_L = 0.8
/** The silk: one sheet hanging from the staff's top half, a slow wave along it; `ph` sets the wave (six
 * phases rock it). Its normals face up: the silk shader lights both faces from that. */
export function flagClothMesh(ph = 0): MB {
  const mb = new MB(), nu = 10, nv = 12, d: Vec3 = [-Math.sin(FLAG_A), Math.cos(FLAG_A), 0]
  const at = (t: number): Vec3 => [d[0] * t * FLAG_L, 0.05 + d[1] * t * FLAG_L, 0]
  const P = (u: number, v: number): Vec3 => {
    const a = at(0.48 + u * 0.48), w = 0.46 * v
    return [a[0] + 0.05 * v + 0.015 * Math.sin(v * 7 + ph), a[1] - 0.12 * v * v + 0.03 * Math.sin(v * 6.5 + u * 2 + ph), a[2] + w]
  }
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const u = i / nu, v = j / nv, p = P(u, v), e = 0.01
    const pu = P(Math.min(1, u + e), v), pv = P(u, Math.min(1, v + e))
    const a = [pu[0] - p[0], pu[1] - p[1], pu[2] - p[2]], b = [pv[0] - p[0], pv[1] - p[1], pv[2] - p[2]]
    let n: Vec3 = [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!]
    const l = Math.hypot(...n) || 1
    n = [n[0] / l, n[1] / l, n[2] / l]
    if (n[1] < 0) n = [-n[0], -n[1], -n[2]]
    mb.v(p, n, [u, v], MAT.silk)
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j; mb.q(a, a + nv + 1, a + nv + 2, a + 1) }
  return mb
}

/** Divisão livre: a thin brass blade lying flat, its ebony grip and brass guard. */
export function bladeMesh(): MB {
  const mb = new MB()
  extrude([[0.0, -0.035], [0.62, -0.03], [0.82, 0], [0.62, 0.03], [0.0, 0.035]], 0.012, MAT.brass, MAT.brass, (x, z) => [x, z], mb, 0, 0.006)
  extrude(roundRect(0.3, 0.075, 0.03, 4).map(([x, z]) => [x - 0.15, z] as Vec2), 0.03, MAT.ebony, MAT.ebony, (x, z) => [x, z], mb, 0, 0.008)
  extrude(roundRect(0.03, 0.11, 0.01, 2), 0.035, MAT.brass, MAT.brass, (x, z) => [x, z], mb, 0, 0.006)
  return mb
}

/** Carta virada: the crupiê's peek mirror, a brass frame round a mirror and a short brass handle. */
export function mirrorMesh(): MB {
  const mb = new MB(), R = 0.22
  lathe([{ mat: MAT.brass, pts: [[R - 0.02, 0.0], [R + 0.03, 0.0], [R + 0.04, 0.025], [R + 0.025, 0.05], [R - 0.02, 0.05], [R - 0.03, 0.04]] }], 48, mb)
  lathe([{ mat: MAT.mirror, pts: [[R - 0.02, 0.035], [0, 0.04]] }], 48, mb)
  const handle = lathe([
    { mat: MAT.brass, pts: [[0.03, 0], [0.032, 0.06]] },
    { mat: MAT.brass, pts: [[0.032, 0.06], [0.036, 0.2], [0.03, 0.3], [0.02, 0.33], [0, 0.335]] },
  ], 14)
  mb.add(handle, Q.axis(0, 0, 1, -Math.PI / 2), [R + 0.03, 0.025, 0])
  return mb
}

/** Curinga: a brass jester's bell hanging from the shoe, and its loop. */
export function bellMesh(): MB {
  const mb = new MB()
  lathe([{ mat: MAT.brass, pts: [[0, 0.17], [0.05, 0.165], [0.085, 0.13], [0.1, 0.085], [0.09, 0.04], [0.06, 0.012], [0.03, 0.004], [0, 0]] }], 32, mb)
  const loop = lathe([{ mat: MAT.brass, pts: [[0.028, -0.008], [0.036, 0], [0.028, 0.008], [0.02, 0], [0.028, -0.008]] }], 16)
  mb.add(loop, Q.axis(1, 0, 0, Math.PI / 2), [0, 0.185, 0])
  return mb
}

/* ---------- the poker's wave 1: the Degrau's brass step, the Rede's folded net, the Mordaça's ribbon ---------- */
/** An art deco step: three brass treads rising to the right, each with a bevelled cap catching the
 * lamp and two ebony inlay lines along its riser. */
export function stepMesh(): MB {
  const mb = new MB()
  const D = 0.2, H = 0.045, run = 0.11
  for (let k = 0; k < 3; k++) {
    const w = run * (3 - k)
    const x0 = -run * 1.5 + run * k + w / 2   // each tread starts one run further right and reaches the top's right edge
    box(w, H, D, MAT.brass, mb, [x0, k * H, 0])
    box(w + 0.008, 0.007, D + 0.008, MAT.brass, mb, [x0, (k + 1) * H - 0.0035, 0])
    for (const y of [0.32, 0.68]) box(run + 0.002, 0.005, 0.004, MAT.ebony, mb, [-run * 1.5 + run * k + run / 2, k * H + H * y, -D / 2 - 0.001])
  }
  return mb
}

/** The net: a diamond mesh of fine silk thread, folded once (the fold's upper layer smaller), a brass
 * bar along its edge and brass rings at the bar's ends. */
export function netMesh(): MB {
  const mb = new MB()
  const t = 0.0042
  const layer = (W: number, D: number, y: number, off: Vec2) => {
    // threads at +-45 degrees, clipped to the W x D rectangle (Liang-Barsky)
    const step = 0.052
    for (const [dx, dz] of [[Math.SQRT1_2, Math.SQRT1_2], [Math.SQRT1_2, -Math.SQRT1_2]] as Vec2[]) {
      for (let c = -(W + D); c <= W + D; c += step) {
        const p0: Vec2 = [-dz * c, dx * c]   // a point on the line, offset along its normal
        let t0 = -10, t1 = 10
        for (const [pp, dd, lo, hi] of [[p0[0], dx, -W / 2, W / 2], [p0[1], dz, -D / 2, D / 2]] as [number, number, number, number][]) {
          if (Math.abs(dd) < 1e-6) { if (pp < lo || pp > hi) { t0 = 1; t1 = 0 } continue }
          let a = (lo - pp) / dd, b = (hi - pp) / dd
          if (a > b) [a, b] = [b, a]
          t0 = Math.max(t0, a); t1 = Math.min(t1, b)
        }
        if (t1 - t0 < 0.02) continue
        const len = t1 - t0, mid: Vec2 = [p0[0] + (dx * (t0 + t1)) / 2, p0[1] + (dz * (t0 + t1)) / 2]
        mb.add(box(len, t, t, MAT.netSilk), Q.axis(0, 1, 0, Math.atan2(-dz, dx)), [mid[0] + off[0], y + Math.sin(c * 31) * 0.0015, mid[1] + off[1]])
      }
    }
  }
  layer(0.4, 0.27, 0.002, [0, 0])
  layer(0.4, 0.13, 0.009, [0, -0.07])   // the folded-over half, toward the bar
  // the fold's rounded edge: a thicker silk cord
  box(0.41, 0.008, 0.008, MAT.netSilk, mb, [0, 0.004, -0.005])
  // the brass bar and its two rings
  box(0.46, 0.02, 0.02, MAT.brass, mb, [0, 0, -0.145])
  for (const x of [-0.245, 0.245]) mb.add(lathe([{ mat: MAT.brass, pts: [[0.018, 0], [0.024, 0.008], [0.018, 0.016], [0.011, 0.008], [0.018, 0]] }], 20), Q.id(), [x, 0, -0.145])
  return mb
}

/** The ribbon round the pot: a band of mint silk standing round the chips (radius `R`), and a bow
 * with two tails on the near side. */
export function ribbonMesh(R = 0.42): MB {
  const mb = new MB()
  const H = 0.05, y0 = 0.035, seg = 72
  const ring: [number, number][] = []
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * TAU, c = Math.cos(a), s = Math.sin(a), wob = 1 + Math.sin(a * 5) * 0.015
    const lo = mb.v([c * R * wob, y0, s * R * wob], [c, 0, s], [i / seg, 0], MAT.mintSilk)
    const hi = mb.v([c * R * wob, y0 + H, s * R * wob], [c, 0, s], [i / seg, 1], MAT.mintSilk)
    ring.push([lo, hi])
  }
  for (let i = 0; i < seg; i++) mb.q(ring[i]![0], ring[i + 1]![0], ring[i + 1]![1], ring[i]![1])
  // the bow: two loops (strips bent in a vertical ellipse) and two tails, at the band's near side (-z)
  const loop = (dir: number) => {
    const pts: Vec2[] = []
    for (let i = 0; i <= 16; i++) { const a = (i / 16) * TAU; pts.push([dir * (0.06 + Math.cos(a - Math.PI) * 0.06 + 0.06), y0 + H * 0.5 + Math.sin(a) * 0.045 + 0.03]) }
    for (let i = 0; i < 16; i++) {
      const [x0, yA] = pts[i]!, [x1, yB] = pts[i + 1]!
      const a = mb.v([x0, yA, -R - 0.012], [0, 0, -1], [0, 0], MAT.mintSilk), b = mb.v([x1, yB, -R - 0.012], [0, 0, -1], [1, 0], MAT.mintSilk)
      const c = mb.v([x1, yB, -R - 0.05], [0, 0, -1], [1, 1], MAT.mintSilk), d = mb.v([x0, yA, -R - 0.05], [0, 0, -1], [0, 1], MAT.mintSilk)
      mb.q(a, b, c, d)
    }
  }
  loop(1); loop(-1)
  for (const dir of [1, -1]) {
    const a = mb.v([0, y0 + H * 0.5, -R - 0.02], [0, 1, 0], [0, 0], MAT.mintSilk), b = mb.v([dir * 0.03, y0 + H * 0.5, -R - 0.02], [0, 1, 0], [1, 0], MAT.mintSilk)
    const c = mb.v([dir * 0.1, 0.004, -R - 0.17], [0, 1, 0], [1, 1], MAT.mintSilk), d = mb.v([dir * 0.05, 0.004, -R - 0.18], [0, 1, 0], [0, 1], MAT.mintSilk)
    mb.q(a, b, c, d)
  }
  // the knot
  box(0.045, 0.045, 0.03, MAT.mintSilk, mb, [0, y0 + H * 0.5 + 0.005, -R - 0.03])
  return mb
}
