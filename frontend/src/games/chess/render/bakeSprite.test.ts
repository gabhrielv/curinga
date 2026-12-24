import { afterEach, describe, expect, it } from 'vitest'
import type { BakeJob, BakeType } from './bake'
import { bake } from './bakeSprite'
import { HEIGHT } from './models'
import { camera, setElevation } from './camera'

const covered = (t0: Uint8Array) => { let n = 0; for (let i = 3; i < t0.length; i += 4) if (t0[i]! > 0) n++; return n }

describe('bake: one model ray-marched into textures', () => {
  it.each(['pawn', 'knight', 'bishop', 'rook', 'queen', 'king', 'chancellor', 'archbishop', 'amazon'] as BakeType[])('%s: standing and lying, a covered sprite with its anchor inside', (type) => {
    for (const pose of ['stand', 'lie'] as const) {
      const s = bake({ type, pose, scale: 20, elev: 46 })
      expect(s).toMatchObject({ type, pose, scale: 20, elev: 46 })
      expect(s.w).toBeGreaterThan(0)
      expect(s.h).toBeGreaterThan(0)
      expect(s.t0.length).toBe(s.w * s.h * 4)
      expect(s.t1.length).toBe(s.w * s.h * 4)
      expect(s.t2).toBeNull()
      expect(covered(s.t0)).toBeGreaterThan(s.w * s.h * 0.15)
      expect(s.ax).toBeGreaterThanOrEqual(0); expect(s.ax).toBeLessThanOrEqual(s.w)
      expect(s.ay).toBeGreaterThanOrEqual(0); expect(s.ay).toBeLessThanOrEqual(s.h)
    }
  })

  it.each(['wall', 'armorF', 'armorB'] as BakeType[])('%s: what a card puts on the board stands whole inside its picture', (type) => {
    const s = bake({ type, pose: 'stand', scale: 40, elev: 46 })
    const at = (x: number, y: number) => s.t0[(y * s.w + x) * 4 + 3]!
    expect(covered(s.t0)).toBeGreaterThan(s.w * s.h * 0.1)
    for (let x = 0; x < s.w; x++) { expect(at(x, 0)).toBe(0); expect(at(x, s.h - 1)).toBe(0) }
    for (let y = 0; y < s.h; y++) { expect(at(0, y)).toBe(0); expect(at(s.w - 1, y)).toBe(0) }
    let gold = 0
    for (let i = 1; i < s.t1.length; i += 4) if (s.t1[i]! > 128) gold++
    expect(gold, 'brass fillets').toBeGreaterThan(0)
  })

  it('a wall is lower than a pawn, and the near half of the armour leaves the head free', () => {
    expect(HEIGHT.wall).toBeLessThan(HEIGHT.pawn)
    expect(HEIGHT.armorF).toBeLessThan(HEIGHT.pawn * 0.7)
  })

  it('a piece with a horse\'s head wears the top of the other: taller than a knight, each by its hat', () => {
    expect(HEIGHT.chancellor).toBeGreaterThan(HEIGHT.knight)
    expect(HEIGHT.archbishop).toBeGreaterThan(HEIGHT.chancellor)
    expect(HEIGHT.amazon).toBeGreaterThan(HEIGHT.archbishop)
    expect(HEIGHT.amazon).toBeLessThan(HEIGHT.king)
  })

  it('a piece seen from higher (the phone) is shorter on screen', () => {
    const desk = bake({ type: 'king', pose: 'stand', scale: 20, elev: 46 })
    const phone = bake({ type: 'king', pose: 'stand', scale: 20, elev: 56 })
    expect(phone.h).toBeLessThan(desk.h)
  })

  it('the clock and the book carry their materials; the button does not', () => {
    for (const type of ['clock', 'book'] as const) {
      const s = bake({ type, pose: 'stand', scale: 6, elev: 46 })
      expect(s.t2?.length).toBe(s.w * s.h * 4)
    }
    expect(bake({ type: 'button', pose: 'stand', scale: 20, elev: 46 }).t2).toBeNull()
  })

  // Found in review (18/10/2026): a job's size and model went unchecked; a bad one could take the
  // tab's memory or bake a NaN-sized sprite.
  it('refuses a model it does not know and keeps the size sane', () => {
    expect(() => bake({ type: 'dragon', pose: 'stand', scale: 20, elev: 46 } as unknown as BakeJob)).toThrow('bake: unknown model')
    expect(() => bake({ type: 'pawn', pose: 'sit', scale: 20, elev: 46 } as unknown as BakeJob)).toThrow('bake: unknown model')
    const huge = bake({ type: 'pawn', pose: 'stand', scale: 1e6, elev: 46 })
    expect(huge.scale).toBe(400)
    expect(bake({ type: 'pawn', pose: 'stand', scale: 20, elev: 200 }).elev).toBe(80)
  })
})

describe('the camera', () => {
  afterEach(() => setElevation(46))

  it('the phone looks from higher and runs the board deeper, lit as before', () => {
    setElevation(56, 1.15)
    expect(camera.SR).toBeCloseTo(Math.sin((56 * Math.PI) / 180))
    expect(camera.SE).toBeCloseTo(camera.SR * 1.15)
    expect(camera.CE).toBeCloseTo(Math.cos((56 * Math.PI) / 180))
    setElevation(46)
    expect(camera.SE).toBeCloseTo(camera.SR)
  })
})
