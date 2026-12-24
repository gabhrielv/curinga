/* The piece baker, carried over from the approved mockup (.superpowers/brainstorm/xadrez-motor/bake.js).
   Pure: bake.worker.ts runs it off the main thread.

   Every piece is a signed distance field: an art deco lathe profile with an octagonal cross-section
   (so crystal and obsidian catch the light on facets), faceted gem heads, and an extruded, chamfered
   horse head for the knight. This worker ray-marches each piece once, from the game camera
   (orthographic, looking down at the table's elevation), into two textures:
     t0 = camera-space normal (rgb) + coverage (a)
     t1 = thickness (r), gold (g), ambient occlusion (b), height along the piece (a)
   The clock and the book also get t2: their material ids and display/page UVs.
   The renderer lights those textures every frame, so the lamp can move. */

import type { BakeJob, BakedSprite, BakeType } from './bake'
import { HATTED, isHatted, isObject, OBJECTS, sdHat } from './chaosModels'
import { HEIGHT } from './models'
import { box, C8, clamp01, gem, R2, rbox, rho8, S8, type Sdf, sdPoly, smin, type V3 } from './sdf'

// shared stepped base, in (r, y)
const BASE = [0.30, 0, 0.312, 0.014, 0.312, 0.056, 0.276, 0.056, 0.276, 0.100,
  0.258, 0.100, 0.258, 0.132, 0.228, 0.132, 0.228, 0.162]
const profile = (rest: number[]): number[] => [0, 0, ...BASE, ...rest]

type PieceKind = Exclude<BakeType, 'clock' | 'book' | 'button' | keyof typeof OBJECTS>

const KNIGHT = profile([0.205, 0.176, 0.150, 0.215, 0, 0.215])
const P: Record<PieceKind, number[]> = {
  pawn: profile([0.190, 0.172, 0.150, 0.330, 0.108, 0.500, 0.172, 0.515, 0.172, 0.566, 0.118, 0.582, 0.092, 0.625, 0, 0.625]),
  rook: profile([0.205, 0.176, 0.186, 0.420, 0.166, 0.790, 0.214, 0.808, 0.214, 0.858, 0.226, 0.872, 0.226, 1.080,
    0.150, 1.080, 0.150, 1.035, 0, 1.035]),
  knight: KNIGHT, chancellor: KNIGHT, archbishop: KNIGHT,
  amazon: profile([0.216, 0.176, 0.176, 0.300, 0.150, 0.372, 0.196, 0.388, 0.196, 0.440, 0.150, 0.456, 0, 0.456]),
  bishop: profile([0.196, 0.176, 0.150, 0.420, 0.102, 0.655, 0.162, 0.672, 0.162, 0.722, 0.108, 0.740, 0.084, 0.790, 0, 0.790]),
  queen: profile([0.212, 0.176, 0.160, 0.420, 0.118, 0.625, 0.168, 0.640, 0.168, 0.700, 0.120, 0.716, 0.104, 0.960,
    0.140, 1.010, 0.205, 1.205, 0.205, 1.262, 0, 1.262]),
  king: profile([0.218, 0.176, 0.166, 0.430, 0.124, 0.660, 0.176, 0.676, 0.176, 0.736, 0.126, 0.752, 0.110, 1.060,
    0.142, 1.110, 0.212, 1.318, 0.212, 1.382, 0, 1.382]),
}

// art deco horse head, facing left, in (x, y); extruded along z
const HORSE = [0.205, 0.200, 0.226, 0.420, 0.206, 0.610, 0.246, 0.652, 0.196, 0.712, 0.228, 0.772,
  0.168, 0.860, 0.190, 0.918, 0.118, 1.020, 0.082, 1.205, 0.022, 1.110, -0.040, 1.090,
  -0.150, 1.010, -0.268, 0.872, -0.305, 0.808, -0.296, 0.748, -0.205, 0.722, -0.170, 0.668,
  -0.080, 0.646, -0.060, 0.540, -0.120, 0.380, -0.178, 0.200]

function box2(x: number, z: number, hx: number, hz: number): number {
  const qx = Math.abs(x) - hx, qz = Math.abs(z) - hz
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0)
}

/* Object materials (written to the third texture): 0 lacquer, 1 brass, 2 display glass, 3 paper,
   4 page edges, 5 leather, 6 ribbon */

// chess clock: bordeaux lacquer case whose front leans back toward the player, brass corners and
// plinth, two black glass displays set in brass bezels; the displays carry UVs so the time is drawn
// inside them
const CK_TILT = Math.atan(0.44)
const CKU = [0, Math.cos(CK_TILT), Math.sin(CK_TILT)] as const
const CKN = [0, Math.sin(CK_TILT), -Math.cos(CK_TILT)] as const
const CKO = [0, 0.84, -0.62 + 0.69 * 0.44] as const
function ckLocal(x: number, y: number, z: number): V3 {
  const dy = y - CKO[1], dz = z - CKO[2]
  return [x, dy * CKU[1] + dz * CKU[2], dy * CKN[1] + dz * CKN[2]]
}
const WIN = { cx: 0.85, hw: 0.70, hh: 0.37, glass: -0.055 }
function sdClock(x: number, y: number, z: number): number {
  const [lx, ly, lz] = ckLocal(x, y, z)
  let d = Math.max(rbox(x, y, z, 0, 0.76, 0, 1.66, 0.74, 0.62, 0.06), lz)
  // brass corner columns
  const col = Math.max(rbox(Math.abs(x), y, z, 1.68, 0.76, 0, 0.08, 0.73, 0.64, 0.04), lz - 0.01)
  d = Math.min(d, col)
  // stepped brass plinth
  d = Math.min(d, rbox(x, y, z, 0, 0.055, -0.03, 1.86, 0.055, 0.70, 0.02))
  // recessed windows with a glass pane at the bottom of the recess
  const rec = box(Math.abs(lx), ly, lz, WIN.cx, 0, 0, WIN.hw + 0.05, WIN.hh + 0.05, 0.09)
  d = Math.max(d, -rec)
  d = Math.min(d, box(Math.abs(lx), ly, lz, WIN.cx, 0, WIN.glass - 0.02, WIN.hw + 0.06, WIN.hh + 0.06, 0.02))
  // top panel where the buttons sit
  d = Math.min(d, rbox(x, y, z, 0, 1.515, 0.30, 1.45, 0.035, 0.27, 0.015))
  return d
}
function matClock(x: number, y: number, z: number): V3 {
  const [lx, ly, lz] = ckLocal(x, y, z)
  if (y < 0.115) return [1, 0, 0]
  if (Math.abs(x) > 1.60) return [1, 0, 0]
  const ax = Math.abs(lx)
  const inX = Math.abs(ax - WIN.cx) < WIN.hw, inY = Math.abs(ly) < WIN.hh
  if (lz < -0.03 && lz > -0.11 && Math.abs(ax - WIN.cx) < WIN.hw + 0.06 && Math.abs(ly) < WIN.hh + 0.06) {
    if (inX && inY && lz < WIN.glass + 0.012) {
      const win = lx < 0 ? 0 : 1, left = (win ? WIN.cx : -WIN.cx) - WIN.hw
      const u = clamp01((lx - left) / (2 * WIN.hw))
      return [2, (win + u) / 2, clamp01((WIN.hh - ly) / (2 * WIN.hh))]
    }
    return [1, 0, 0] // brass bezel and recess walls
  }
  if (y > 1.49 && (Math.abs(z - 0.30) > 0.24 || Math.abs(x) > 1.40)) return [1, 0, 0]
  return [0, 0, 0]
}
function sdButton(x: number, y: number, z: number): number {
  const r = rho8(x, z)
  const stem = Math.max(r - 0.12, -y, y - 0.16)
  const cap = Math.max(r - 0.25, 0.14 - y, y - 0.22)
  const dome = gem(x, y, z, 0, 0.22, 0, 0.17, 0.42)
  return Math.min(stem, Math.min(cap, dome))
}

// the score book, open on the table: leather boards, two page blocks that arch up and dive into the
// gutter
const BK = { hw: 2.36, hd: 3.52, px0: 0.055, pw: 2.205, pd: 3.40 }
function pageTop(ax: number): number {
  const t = clamp01((ax - BK.px0) / BK.pw); const s = Math.min(t / 0.30, 1)
  return 0.066 + 0.108 * Math.sin((s * Math.PI) / 2) - 0.038 * t
}
function sdBook(x: number, y: number, z: number): number {
  let d = rbox(x, y, z, 0, 0.026, 0, BK.hw, 0.026, BK.hd, 0.022)
  const ax = Math.abs(x)
  const foot = box2(ax - (BK.px0 + BK.pw / 2), z, BK.pw / 2, BK.pd)
  const top = pageTop(ax)
  d = Math.min(d, Math.max(foot, 0.045 - y, y - top) * 0.8)
  d = Math.min(d, box(x, y, z, 0.18, 0.006, -BK.hd - 0.22, 0.055, 0.006, 0.32)) // the ribbon
  return d
}
function matBook(x: number, y: number, z: number): V3 {
  const ax = Math.abs(x)
  if (z < -BK.hd + 0.02 && Math.abs(x - 0.18) < 0.06 && y < 0.02) return [6, 0, 0]
  const foot = box2(ax - (BK.px0 + BK.pw / 2), z, BK.pw / 2, BK.pd)
  if (foot < 0.004 && y > 0.044) {
    const top = pageTop(ax)
    if (y > top - 0.012) return [3, clamp01((x + BK.px0 + BK.pw) / (2 * (BK.px0 + BK.pw))), clamp01((BK.pd - z) / (2 * BK.pd))]
    return [4, 0, y]
  }
  // a tooled gold line around the cover
  const edge = Math.min(BK.hw - ax, BK.hd - Math.abs(z))
  if (y > 0.04 && edge > 0.035 && edge < 0.052) return [1, 0, 0]
  return [5, 0, 0]
}

// the clock is turned toward the board so its right side shows; the book a hair toward the player
const CYAW = (20 * Math.PI) / 180, CYc = Math.cos(CYAW), CYs = Math.sin(CYAW)
const BYAW = (-2 * Math.PI) / 180, BYc = Math.cos(BYAW), BYs = Math.sin(BYAW)
function objMat(type: BakeType, x: number, y: number, z: number): V3 | null {
  if (type === 'clock') return matClock(x * CYc - z * CYs, y, x * CYs + z * CYc)
  if (type === 'book') return matBook(x * BYc - z * BYs, y, x * BYs + z * BYc)
  return null
}
// the horse's head and neck, chamfered; under a hat it loses its ears
function sdHorse(x: number, y: number, z: number, hat: boolean): number {
  const d2 = sdPoly(x, y, HORSE), dz = Math.abs(z) - 0.118
  let k = Math.max(d2, dz, (d2 + dz + 0.042) * R2) // chamfered extrusion
  k = Math.max(k, -(Math.hypot(x + 0.085, y - 0.955, Math.abs(z) - 0.118) - 0.026)) // the eye
  k = Math.max(k, -(Math.hypot(x + 0.262, y - 0.800, Math.abs(z) - 0.118) - 0.016)) // the nostril
  return hat ? Math.max(k, y - 1.075) : k
}

function sdPiece(type: BakeType, x: number, y: number, z: number): number {
  if (isObject(type)) return OBJECTS[type].sd(x, y, z)
  if (type === 'clock') return sdClock(x * CYc - z * CYs, y, x * CYs + z * CYc)
  if (type === 'book') return sdBook(x * BYc - z * BYs, y, x * BYs + z * BYc)
  if (type === 'button') return sdButton(x, y, z)
  const r = rho8(x, z)
  let d = sdPoly(r, y, P[type])
  switch (type) {
    case 'pawn':
      d = smin(d, gem(x, y, z, 0, 0.742, 0, 0.152), 0.02)
      break
    case 'rook': {
      if (y > 0.97) {
        const a = x * C8 - z * S8, b = x * S8 + z * C8 // crenels follow the facets
        // the crenels cut the rim only: the cup's floor stays whole, so no cross shows on top
        const notch = Math.max(Math.min(Math.abs(a), Math.abs(b)) - 0.05, 0.99 - y, 0.138 - r)
        d = Math.max(d, -notch)
      }
      break
    }
    case 'knight':
      d = smin(d, sdHorse(x, y, z, false), 0.03)
      break
    case 'chancellor': case 'archbishop': case 'amazon':
      d = Math.min(smin(d, sdHorse(x, y - HATTED[type].lift, z, true), 0.03), sdHat(type, x, y, z))
      break
    case 'bishop': {
      let m = gem(x, y, z, 0, 0.990, 0, 0.142, 1.62)
      const sx = x + 0.02, sy = y - 1.02
      const slit = Math.abs(sx * 0.62 + sy * 0.785) - 0.019 // diagonal cut
      const side = -(sx * -0.785 + sy * 0.62) - 0.03
      m = Math.max(m, -Math.max(slit, side))
      d = smin(d, m, 0.025)
      d = Math.min(d, gem(x, y, z, 0, 1.262, 0, 0.044))
      break
    }
    case 'queen': {
      // coronet: eight points rising out of the cup
      const ang = Math.atan2(z, x) + Math.PI / 8
      const f = Math.abs((((ang / (Math.PI / 4)) % 1) + 1) % 1 - 0.5) * 2 // 0 at a point, 1 between
      const top = 1.262 + 0.115 * (1 - f)
      const ring = Math.max(r - 0.205, 1.18 - y, y - top, 0.118 - r) * 0.7
      d = Math.min(d, ring)
      d = Math.min(d, gem(x, y, z, 0, 1.262, 0, 0.112, 0.75))
      d = Math.min(d, gem(x, y, z, 0, 1.430, 0, 0.060))
      break
    }
    case 'king': {
      d = Math.min(d, gem(x, y, z, 0, 1.392, 0, 0.122, 0.6))
      const cross = Math.min(box(x, y, z, 0, 1.585, 0, 0.032, 0.118, 0.032), box(x, y, z, 0, 1.612, 0, 0.098, 0.032, 0.032))
      d = Math.min(d, cross)
      break
    }
  }
  return d
}

// gold inlays: the base band and each piece's collar
function isGold(type: BakeType, x: number, y: number, z: number): number {
  if (type === 'clock' || type === 'book') { const m = objMat(type, x, y, z); return m && m[0] === 1 ? 1 : 0 }
  if (type === 'button') return 1
  if (isObject(type)) return OBJECTS[type].gold(x, y, z)
  // the base's gold collar: the riser and the ledge on top of it. Its limits stay clear of the two
  // flat ledges (y 0.100 and 0.132): a limit at a ledge's own height made a dotted ring
  if (y > 0.103 && y < 0.135) return 1
  if (isHatted(type)) return HATTED[type].gold(y, y - HATTED[type].at[1]) ? 1 : 0
  switch (type) {
    case 'pawn': return y > 0.512 && y < 0.570 ? 1 : 0
    case 'rook': return y > 0.805 && y < 0.862 ? 1 : 0
    case 'bishop': return (y > 0.669 && y < 0.726) || y > 1.21 ? 1 : 0
    case 'queen': return (y > 0.637 && y < 0.704) || (y > 1.18 && y < 1.40 && rho8(x, z) > 0.118) || y > 1.37 ? 1 : 0
    case 'king': return (y > 0.673 && y < 0.740) || y > 1.46 ? 1 : 0
  }
  return 0
}

// pose transform: standing, or lying on its side (captured pieces on the table)
function makeSdf(type: BakeType, pose: 'stand' | 'lie'): Sdf {
  if (pose === 'stand') return (x, y, z) => sdPiece(type, x, y, z)
  const L = HEIGHT[type], R = 0.312
  const ca = Math.cos(0.42), sa = Math.sin(0.42)
  return (x, y, z) => {
    const rx = x * ca - z * sa, rz = x * sa + z * ca // turned a little toward the camera
    return sdPiece(type, R - y, rx + L / 2, rz)
  }
}
function makeGold(type: BakeType, pose: 'stand' | 'lie'): Sdf {
  if (pose === 'stand') return (x, y, z) => isGold(type, x, y, z)
  const L = HEIGHT[type], R = 0.312, ca = Math.cos(0.42), sa = Math.sin(0.42)
  return (x, y, z) => { const rx = x * ca - z * sa, rz = x * sa + z * ca; return isGold(type, R - y, rx + L / 2, rz) }
}

export function bake(job: BakeJob): BakedSprite {
  const { type, pose } = job
  // a job is the page's own, but a bad one must not take the tab's memory: a known model, a sane size
  if (!Object.hasOwn(HEIGHT, type) || (pose !== 'stand' && pose !== 'lie')) throw new Error('bake: unknown model ' + String(type))
  const scale = Math.min(400, Math.max(1, Number(job.scale) || 1))
  const elev = Math.min(80, Math.max(10, Number(job.elev) || 46))
  const EE = (elev * Math.PI) / 180, SEj = Math.sin(EE), CEj = Math.cos(EE)
  const DX = 0, DY = -SEj, DZ = CEj, UX = 0, UY = CEj, UZ = SEj
  const sdf = makeSdf(type, pose), gold = makeGold(type, pose)
  const H = HEIGHT[type]
  // world bounding box
  let bx0: number, bx1: number, by0: number, by1: number, bz0: number, bz1: number
  if (type === 'clock') { bx0 = -2.05; bx1 = 2.05; bz0 = -1.40; bz1 = 1.40; by0 = 0; by1 = 1.58 }
  else if (type === 'book') { bx0 = -2.55; bx1 = 2.55; bz0 = -4.15; bz1 = 3.70; by0 = 0; by1 = 0.20 }
  else if (type === 'button') { bx0 = -0.30; bx1 = 0.30; bz0 = -0.30; bz1 = 0.30; by0 = 0; by1 = 0.36 }
  else if (isObject(type)) { const [hx, hz] = OBJECTS[type].half; bx0 = -hx; bx1 = hx; bz0 = -hz; bz1 = hz; by0 = 0; by1 = H }
  else if (pose === 'stand') { bx0 = -0.36; bx1 = 0.36; bz0 = -0.36; bz1 = 0.36; by0 = 0; by1 = H + 0.02 }
  else { bx0 = -H / 2 - 0.42; bx1 = H / 2 + 0.42; bz0 = -0.62; bz1 = 0.62; by0 = 0; by1 = 0.66 }
  // screen extent of the box
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9
  for (const x of [bx0, bx1]) for (const y of [by0, by1]) for (const z of [bz0, bz1]) {
    const u = x, v = y * UY + z * UZ
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v)
  }
  const pad = 2 / scale
  u0 -= pad; u1 += pad; v0 -= pad; v1 += pad
  const W = Math.ceil((u1 - u0) * scale), Hh = Math.ceil((v1 - v0) * scale)
  const t0 = new Uint8Array(W * Hh * 4), t1 = new Uint8Array(W * Hh * 4)
  const isObj = type === 'clock' || type === 'book'
  const t2 = isObj ? new Float32Array(W * Hh * 4) : null
  const eps = 0.0015
  const pxw = 1 / scale
  const lo = [bx0, by0, bz0], hi = [bx1, by1, bz1], dirs = [DX, DY, DZ]
  // one ray through the screen point (u, v), from a plane behind the box: where it meets the
  // surface, or how close it passed when it misses (that is the silhouette's coverage)
  const cast = (u: number, v: number) => {
    const ox = u, oy = v * UY - 3 * DY, oz = v * UZ - 3 * DZ, orgs = [ox, oy, oz]
    let tmin = 0, tmax = 12
    for (let a = 0; a < 3; a++) { // clip the ray to the box (slab method)
      const da = dirs[a]!, oa = orgs[a]!, la = lo[a]!, ha = hi[a]!
      if (Math.abs(da) < 1e-9) { if (oa < la || oa > ha) return null; continue }
      let ta = (la - oa) / da, tb = (ha - oa) / da
      if (ta > tb) { const q = ta; ta = tb; tb = q }
      tmin = Math.max(tmin, ta); tmax = Math.min(tmax, tb)
    }
    if (tmin > tmax) return null
    let t = tmin, hit = false, minD = 1e9, minT = t
    for (let k = 0; k < 160 && t < tmax; k++) {
      const d = sdf(ox + DX * t, oy + DY * t, oz + DZ * t)
      if (d < minD) { minD = d; minT = t }
      if (d < 0.0004) { hit = true; break }
      t += Math.max(d * 0.7, 0.0006)
    }
    return { hit, t, minD, minT, ox, oy, oz }
  }
  const normalAt = (x: number, y: number, z: number): V3 => {
    const nx = sdf(x + eps, y, z) - sdf(x - eps, y, z), ny = sdf(x, y + eps, z) - sdf(x, y - eps, z), nz = sdf(x, y, z + eps) - sdf(x, y, z - eps)
    const nl = Math.hypot(nx, ny, nz) || 1
    return [nx / nl, ny / nl, nz / nl]
  }
  // gold over a square footprint `foot` wide around a surface point, n x n samples on its tangent
  // plane, so a thin ring comes out as a smooth line instead of a row of steps and dots
  const goldAt = (hx: number, hy: number, hz: number, nx: number, ny: number, nz: number, foot: number, n: number) => {
    const nd = Math.min(nx * DX + ny * DY + nz * DZ, -0.25) // held away from grazing
    let g = 0
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      const ou = ((a + 0.5) / n - 0.5) * foot, ov = ((b + 0.5) / n - 0.5) * foot
      const s = -(nx * ou + ny * ov * UY + nz * ov * UZ) / nd // slide along the ray back onto the plane
      g += gold(hx + ou + DX * s, hy + ov * UY + DY * s, hz + ov * UZ + DZ * s)
    }
    return g / (n * n)
  }
  for (let j = 0; j < Hh; j++) {
    const v = v1 - (j + 0.5) / scale
    for (let i = 0; i < W; i++) {
      const u = u0 + (i + 0.5) / scale
      const c = cast(u, v); if (!c) continue
      let t = c.t, cov: number
      if (c.hit) cov = 1
      else { cov = 1 - c.minD / (pxw * 0.85); if (cov <= 0) continue; t = c.minT }
      const { ox, oy, oz, hit } = c
      const hx = ox + DX * t, hy = oy + DY * t, hz = oz + DZ * t
      const [nx, ny, nz] = normalAt(hx, hy, hz)
      let g: number
      if (isObj) {
        // four surface samples a third of a pixel apart: the brass border comes out anti-aliased
        const q = pxw * 0.33; let g4 = 0
        for (const [ou, ov] of [[q, q], [-q, q], [q, -q], [-q, -q]] as [number, number][]) g4 += gold(hx + ou, hy + ov * UY, hz + ov * UZ)
        g = g4 / 4
      } else g = goldAt(hx, hy, hz, nx, ny, nz, pxw, 4)
      // camera-space normal: x right, y up, z toward the viewer
      const cx = nx, cy = nx * UX + ny * UY + nz * UZ, cz = -(nx * DX + ny * DY + nz * DZ)
      // thickness: march through to the far side
      let th = 0
      if (hit) {
        let tt = t + 0.004
        for (let k = 0; k < 90; k++) {
          const d = sdf(ox + DX * tt, oy + DY * tt, oz + DZ * tt)
          if (d > 0.0004) break
          tt += Math.max(-d * 0.8, 0.004)
        }
        th = tt - t
      }
      // ambient occlusion
      let ao = 0
      for (let k = 1; k <= 4; k++) {
        const h = 0.018 * k
        ao += ((h - Math.max(sdf(hx + nx * h, hy + ny * h, hz + nz * h), 0)) / h) * 0.5 ** k
      }
      ao = Math.min(Math.max(1 - ao * 1.15, 0), 1)
      const o = (j * W + i) * 4
      t0[o] = (cx * 0.5 + 0.5) * 255; t0[o + 1] = (cy * 0.5 + 0.5) * 255; t0[o + 2] = (cz * 0.5 + 0.5) * 255
      t0[o + 3] = Math.min(cov, 1) * 255
      t1[o] = Math.min(th / 0.8, 1) * 255
      t1[o + 1] = g * 255
      t1[o + 2] = ao * 255
      t1[o + 3] = Math.min(Math.max(hy / (pose === 'stand' ? H : 0.66), 0), 1) * 255
      if (t2) {
        const m = objMat(type, hx, hy, hz)
        if (m) { t2[o] = m[1]; t2[o + 1] = m[2]; t2[o + 2] = m[0]; t2[o + 3] = 1 }
      }
    }
  }
  // anchor: where the world origin (base centre on the table) lands, in pixels
  return { type, pose, scale, elev, w: W, h: Hh, ax: (0 - u0) * scale, ay: (v1 - 0) * scale, t0, t1, t2 }
}
