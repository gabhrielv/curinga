/** The math the poker table's engine needs (from the approved `poker-motor` mockup): quaternions,
 * 4x4 column-major matrices, a seeded random stream and a few scalar helpers. */

export type Vec2 = [number, number]
export type Vec3 = [number, number, number]
export type Vec4 = [number, number, number, number]
/** x, y, z, w */
export type Quat = [number, number, number, number]
export type Mat4 = number[]

export const TAU = Math.PI * 2

export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v))
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
export const norm2 = (x: number, y: number): Vec2 => {
  const l = Math.hypot(x, y) || 1
  return [x / l, y / l]
}

/** A small seeded stream (mulberry32): the same seed always paints and places the same way. */
export function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const Q = {
  id: (): Quat => [0, 0, 0, 1],
  axis(x: number, y: number, z: number, a: number): Quat {
    const l = Math.hypot(x, y, z) || 1
    const s = Math.sin(a / 2)
    return [(x / l) * s, (y / l) * s, (z / l) * s, Math.cos(a / 2)]
  },
  mul(a: Quat, b: Quat): Quat {
    return [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
  },
  /** Rotations applied in order: x, then y, then z (world axes). */
  euler(x: number, y: number, z: number): Quat {
    return Q.mul(Q.axis(0, 0, 1, z), Q.mul(Q.axis(0, 1, 0, y), Q.axis(1, 0, 0, x)))
  },
  rot(q: Quat, v: Vec3): Vec3 {
    const [qx, qy, qz, qw] = q
    const [vx, vy, vz] = v
    const tx = 2 * (qy * vz - qz * vy)
    const ty = 2 * (qz * vx - qx * vz)
    const tz = 2 * (qx * vy - qy * vx)
    return [vx + qw * tx + qy * tz - qz * ty, vy + qw * ty + qz * tx - qx * tz, vz + qw * tz + qx * ty - qy * tx]
  },
  norm(q: Quat): Quat {
    const l = Math.hypot(...q) || 1
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]
  },
  slerp(a: Quat, b: Quat, t: number): Quat {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
    let bb = b
    if (d < 0) {
      d = -d
      bb = [-b[0], -b[1], -b[2], -b[3]]
    }
    if (d > 0.9995) return Q.norm([a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t])
    const th = Math.acos(d)
    const s = Math.sin(th)
    const wa = Math.sin((1 - t) * th) / s
    const wb = Math.sin(t * th) / s
    return [a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb, a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb]
  },
}

export const M4 = {
  perspective(fovy: number, aspect: number, n: number, f: number): Mat4 {
    const t = 1 / Math.tan(fovy / 2)
    const nf = 1 / (n - f)
    return [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0]
  },
  lookAt(e: Vec3, c: Vec3, up: Vec3): Mat4 {
    let zx = e[0] - c[0]
    let zy = e[1] - c[1]
    let zz = e[2] - c[2]
    let l = Math.hypot(zx, zy, zz)
    zx /= l; zy /= l; zz /= l
    let xx = up[1] * zz - up[2] * zy
    let xy = up[2] * zx - up[0] * zz
    let xz = up[0] * zy - up[1] * zx
    l = Math.hypot(xx, xy, xz)
    xx /= l; xy /= l; xz /= l
    const yx = zy * xz - zz * xy
    const yy = zz * xx - zx * xz
    const yz = zx * xy - zy * xx
    return [
      xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1,
    ]
  },
  mul(a: Mat4, b: Mat4): Mat4 {
    const o: number[] = new Array<number>(16)
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        let s = 0
        for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!
        o[c * 4 + r] = s
      }
    }
    return o
  },
}
