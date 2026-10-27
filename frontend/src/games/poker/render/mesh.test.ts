import { describe, expect, it } from 'vitest'
import { CARD_H, CARD_W, CHIP_H, CHIP_R, cardMesh, chipMesh, tableMesh, type MeshData } from './mesh'

const STRIDE = 9 // position, normal, uv, material
// spread-free max: a table has too many vertices for Math.max(...list)
function max(xs: ArrayLike<number>): number {
  let m = -Infinity
  for (let i = 0; i < xs.length; i++) m = Math.max(m, xs[i]!)
  return m
}

function vertices(m: MeshData) {
  const out: { p: number[]; n: number[] }[] = []
  for (let k = 0; k < m.data.length; k += STRIDE) out.push({ p: [...m.data.slice(k, k + 3)], n: [...m.data.slice(k + 3, k + 6)] })
  return out
}

describe('meshes', () => {
  it('builds the table with unit normals and indices in range', () => {
    for (const shape of [{ a: 5.5, b: 3.1, exp: 2 }, { a: 3.0, b: 7.58, exp: 5 }]) {
      const m = tableMesh(shape.a, shape.b, shape.exp).out()
      const vs = vertices(m)
      for (const { n } of vs) expect(Math.hypot(n[0]!, n[1]!, n[2]!)).toBeCloseTo(1, 2)
      expect(max(m.idx)).toBeLessThan(vs.length)
      expect(m.count).toBe(m.idx.length)
      // the felt reaches the outline; the rosewood runs about a unit past it
      const right = max(vs.map((v) => v.p[0]!))
      expect(right).toBeGreaterThan(shape.a + 0.9)
      expect(right).toBeLessThan(shape.a + 1.1)
    }
  })

  it('a card has thickness and a chip has its radius', () => {
    const card = vertices(cardMesh().out())
    const ys = card.map((v) => v.p[1]!)
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.005)
    expect(Math.max(...card.map((v) => Math.abs(v.p[0]!)))).toBeCloseTo(CARD_W / 2, 6)
    expect(Math.max(...card.map((v) => Math.abs(v.p[2]!)))).toBeCloseTo(CARD_H / 2, 6)
    const chip = vertices(chipMesh().out())
    expect(Math.max(...chip.map((v) => Math.hypot(v.p[0]!, v.p[2]!)))).toBeCloseTo(CHIP_R, 6)
    expect(Math.max(...chip.map((v) => v.p[1]!))).toBeCloseTo(CHIP_H, 6)
  })
})
