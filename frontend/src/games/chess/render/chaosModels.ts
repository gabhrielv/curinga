/** The models chaos cards bring to the table, carried over from the approved mockup: the hats of the three
 * pieces that also leap (a horse's head under the top of the other piece), the wall and the shield. What a
 * card builds on a square is one entry in `OBJECTS`: its distance, where it is brass and its size. */

import type { BakeType } from './bake'
import { C8, gem, rbox, rho8, S8, type Sdf, sdPoly } from './sdf'

/* ---- the pieces of the chaos: the horse's head wears a small copy of the other piece's top ---- */

export interface Hatted {
  /** Where the hat sits on the horse's poll. */
  at: readonly [x: number, y: number]
  /** How far a taller body lifts the head. */
  lift: number
  /** In the hat's own space, over a gold ring. */
  hat: Sdf
  /** The gold besides the base's collar: (height, height over the hat's foot). */
  gold: (y: number, v: number) => boolean
}

const onRing = (v: number, y: number) => v > -0.004 && v < 0.054 && y > 1.0

export const HATTED: Record<'chancellor' | 'archbishop' | 'amazon', Hatted> = {
  // the rook's battlements
  chancellor: {
    at: [0.030, 1.035], lift: 0, gold: (y, v) => onRing(v, y),
    hat: (u, v, z) => {
      const r = rho8(u, z), a = u * C8 - z * S8, b = u * S8 + z * C8
      const cup = sdPoly(r, v, [0, 0.03, 0.150, 0.03, 0.178, 0.075, 0.186, 0.090, 0.186, 0.275, 0.118, 0.275, 0.118, 0.205, 0, 0.205])
      return Math.max(cup, -Math.max(Math.min(Math.abs(a), Math.abs(b)) - 0.046, 0.180 - v, 0.108 - r))
    },
  },
  // the bishop's mitre, cut and with its bead
  archbishop: {
    at: [0.030, 1.050], lift: 0, gold: (y, v) => onRing(v, y) || v > 0.385,
    hat: (u, v, z) => {
      const sx = u + 0.015, sy = v - 0.235
      const slit = Math.abs(sx * 0.62 + sy * 0.785) - 0.018, side = -(sx * -0.785 + sy * 0.62) - 0.03
      const mitre = Math.max(gem(u, v, z, 0, 0.215, 0, 0.128, 1.55), -Math.max(slit, side), 0.03 - v)
      return Math.min(mitre, gem(u, v, z, 0, 0.425, 0, 0.040))
    },
  },
  // the queen's crown, all gold, on a taller body
  amazon: {
    at: [0.030, 1.265], lift: 0.235, gold: (y, v) => (y > 0.384 && y < 0.444) || v > -0.002,
    hat: (u, v, z) => {
      const r = rho8(u, z), ang = Math.atan2(z, u) + Math.PI / 8
      const f = Math.abs((((ang / (Math.PI / 4)) % 1) + 1) % 1 - 0.5) * 2 // 0 at a point, 1 between
      const flare = 0.150 + 0.30 * Math.max(v - 0.05, 0), top = 0.215 + 0.105 * (1 - f)
      const crown = Math.max(r - flare, 0.02 - v, v - top, flare - 0.062 - r) * 0.7
      return Math.min(crown, gem(u, v, z, 0, 0.150, 0, 0.118, 0.85), gem(u, v, z, 0, 0.315, 0, 0.056))
    },
  },
}

export const isHatted = (type: BakeType): type is keyof typeof HATTED => Object.hasOwn(HATTED, type)

/** The hat on its gold ring, in the piece's space. */
export function sdHat(type: keyof typeof HATTED, x: number, y: number, z: number): number {
  const { at, hat } = HATTED[type], u = x - at[0], v = y - at[1]
  const ring = Math.max(rho8(u, z) - 0.172, -v, v - 0.052)
  return Math.min(ring, hat(u, v, z))
}

/* ---- what a card builds on a square ---- */

export interface BoardObject {
  sd: Sdf
  /** Brass on this point of the surface (0 or 1). */
  gold: Sdf
  /** Half its width and half its depth, with room to spare. */
  half: readonly [x: number, z: number]
}

// a low castle wall across one square: a plinth, a body whose stones are cut in the shader, three merlons
const WALL = { hx: 0.455, hz: 0.235, top: 0.440, merlon: 0.625 }
const COURSE = 0.103, STONE = 0.225
const joint = (v: number) => Math.abs(v - Math.round(v))
const sdWall: Sdf = (x, y, z) => {
  const { hx, hz, top, merlon } = WALL
  let d = rbox(x, y, z, 0, 0.055, 0, hx + 0.025, 0.055, hz + 0.045, 0.012)
  d = Math.min(d, rbox(x, y, z, 0, 0.240, 0, hx, 0.180, hz, 0.012))
  d = Math.min(d, rbox(x, y, z, 0, top - 0.012, 0, hx + 0.018, 0.024, hz + 0.022, 0.008))
  const cx = Math.round(Math.max(-1, Math.min(1, x / 0.322))) * 0.322
  d = Math.min(d, rbox(x, y, z, cx, (top + merlon) / 2, 0, 0.108, (merlon - top) / 2 + 0.01, hz - 0.008, 0.014))
  if (y <= 0.115 || y >= top - 0.040) return d
  // the joints of the ashlar, cut a little into the faces
  const row = Math.floor((y - 0.11) / COURSE), shift = row & 1 ? STONE / 2 : 0
  const across = Math.abs(z) > hz - 0.012 ? x : z
  const cut = Math.min(joint((y - 0.11) / COURSE) * COURSE, joint((across + shift) / STONE) * STONE) - 0.0055
  return Math.max(d, -Math.max(cut, Math.min(hx - Math.abs(x), hz - Math.abs(z)) - 0.010))
}

// the shield: eight brass plates round the body, leaning in, pointed at the top, a gap between each two; the
// near half and the far half are two pictures, so the piece stands between them
const PLATE = Math.PI / 4
const plateAt = (x: number, z: number) => {
  const ang = Math.atan2(z, x), mid = Math.round(ang / PLATE) * PLATE, r = Math.hypot(x, z)
  return { mid, u: r * Math.sin(ang - mid), n: r * Math.cos(ang - mid) }
}
const plateRadius = (y: number) => 0.352 - 0.120 * Math.max(0, y - 0.05) - 0.10 * Math.max(0, y - 0.32)
const sdArmor = (near: boolean): Sdf => (x, y, z) => {
  const { mid, u, n } = plateAt(x, z)
  if (near ? Math.sin(mid) > 0.01 : Math.sin(mid) < 0.01) return 0.02
  const r0 = plateRadius(y), tip = 0.555 - Math.abs(u) * 1.15
  let d = Math.max(Math.abs(n - r0) - 0.013, Math.abs(u) - r0 * 0.34, 0.012 - y, (y - tip) * 0.72)
  // a raised rib up the middle, a rivet at each foot
  d = Math.min(d, Math.max(Math.abs(u) - 0.011, Math.abs(n - r0 - 0.012) - 0.010, 0.03 - y, (y - tip + 0.05) * 0.72))
  d = Math.min(d, Math.hypot(u, y - 0.085, n - r0 - 0.012) - 0.020)
  return d * 0.8
}
// brass all over but for a dark line inlaid just inside each plate's edge
const goldArmor: Sdf = (x, y, z) => {
  const u = Math.abs(plateAt(x, z).u)
  const e = Math.min(plateRadius(y) * 0.34 - u, (0.555 - u * 1.15 - y) * 0.65)
  return e > 0.020 && e < 0.031 ? 0 : 1
}

export const OBJECTS: Record<'wall' | 'armorF' | 'armorB', BoardObject> = {
  wall: {
    sd: sdWall, half: [0.50, 0.30],
    gold: (_x, y) => ((y > 0.070 && y < 0.106) || (y > WALL.top - 0.034 && y < WALL.top + 0.010) ? 1 : 0),
  },
  armorF: { sd: sdArmor(true), gold: goldArmor, half: [0.40, 0.40] },
  armorB: { sd: sdArmor(false), gold: goldArmor, half: [0.40, 0.40] },
}

export const isObject = (type: BakeType): type is keyof typeof OBJECTS => Object.hasOwn(OBJECTS, type)
