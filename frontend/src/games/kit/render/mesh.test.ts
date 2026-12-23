import { describe, expect, it } from 'vitest'
import { bellMesh, bladeMesh, bucketMesh, CARD_H, CARD_W, CHIP_H, CHIP_R, cardMesh, chipMesh, coupeMesh, flagClothMesh, flagStaffMesh, MAT, mirrorMesh, netMesh, ribbonMesh, stepMesh, tableMesh, type MeshData } from './mesh'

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

  it("the 21's wave objects are whole, of the mockup's size, and in their materials", () => {
    const mats = (m: MeshData) => { const out = new Set<number>(); for (let k = 8; k < m.data.length; k += STRIDE) out.add(m.data[k]!); return out }
    const span = (m: MeshData, axis: number) => { const vs = vertices(m).map((v) => v.p[axis]!); return Math.max(...vs) - Math.min(...vs) }
    const objects: [string, MeshData, number[], number, number][] = [
      // name, mesh, materials, height, width across x (the mockup's mesh.js: the bottle leans out of the
      // bucket, the staff leans over, the blade's grip sits behind it, the mirror's handle beside it)
      ['bucket', bucketMesh().out(), [MAT.brass, MAT.crushed, MAT.lacquer, MAT.goldEdge], 0.71, 0.69],
      ['coupe', coupeMesh().out(), [MAT.brass], 0.372, 0.45],
      ['flag staff', flagStaffMesh().out(), [MAT.brass], 0.57, 0.81],
      ['blade', bladeMesh().out(), [MAT.brass, MAT.ebony], 0.035, 1.12],
      ['mirror', mirrorMesh().out(), [MAT.brass, MAT.mirror], 0.072, 0.85],
      ['bell', bellMesh().out(), [MAT.brass], 0.22, 0.2],
    ]
    for (const [name, m, want, h, w] of objects) {
      const vs = vertices(m)
      for (const { p, n } of vs) {
        expect(p.every(Number.isFinite), name).toBe(true)
        expect(Math.hypot(n[0]!, n[1]!, n[2]!), name).toBeCloseTo(1, 1)
      }
      expect(max(m.idx), name).toBeLessThan(vs.length)
      expect([...mats(m)].sort(), name).toEqual([...want].sort())
      expect(span(m, 1), name).toBeGreaterThan(h * 0.9)
      expect(span(m, 1), name).toBeLessThan(h * 1.1)
      expect(span(m, 0), name).toBeGreaterThan(w * 0.9)
      expect(span(m, 0), name).toBeLessThan(w * 1.1)
    }
  })

  it("the poker's wave objects are whole, of the mockup's size (± 5%), and in their materials", () => {
    const mats = (m: MeshData) => { const out = new Set<number>(); for (let k = 8; k < m.data.length; k += STRIDE) out.add(m.data[k]!); return out }
    const span = (m: MeshData, axis: number) => { const vs = vertices(m).map((v) => v.p[axis]!); return Math.max(...vs) - Math.min(...vs) }
    // name, mesh, materials, its box across x, up y and along z (the mockup's mesh.js, measured)
    const objects: [string, MeshData, number[], [number, number, number]][] = [
      ['step', stepMesh().out(), [MAT.brass, MAT.ebony], [0.338, 0.1385, 0.208]],
      ['net', netMesh().out(), [MAT.netSilk, MAT.brass], [0.538, 0.02, 0.3055]],
      ['ribbon', ribbonMesh().out(), [MAT.mintSilk], [0.8421, 0.131, 1.0263]],
    ]
    for (const [name, m, want, box] of objects) {
      const vs = vertices(m)
      for (const { p, n } of vs) {
        expect(p.every(Number.isFinite), name).toBe(true)
        expect(Math.hypot(n[0]!, n[1]!, n[2]!), name).toBeCloseTo(1, 1)
      }
      expect(max(m.idx), name).toBeLessThan(vs.length)
      expect([...mats(m)].sort(), name).toEqual([...want].sort())
      box.forEach((size, axis) => {
        expect(span(m, axis), `${name} ${'xyz'[axis]}`).toBeGreaterThan(size * 0.95)
        expect(span(m, axis), `${name} ${'xyz'[axis]}`).toBeLessThan(size * 1.05)
      })
    }
    // a wider ribbon for a bigger pot
    expect(span(ribbonMesh(0.6).out(), 0)).toBeGreaterThan(span(ribbonMesh().out(), 0) + 0.3)
  })

  it("the wave's silks have their own materials; the flag's white silk is untouched", () => {
    expect([MAT.silk, MAT.netSilk, MAT.mintSilk]).toEqual([28, 35, 36])
  })

  it('the flag is one silk sheet whose six phases share their vertices and face up', () => {
    const phases = Array.from({ length: 6 }, (_, k) => flagClothMesh((k / 6) * Math.PI * 2).out())
    for (const m of phases) {
      expect(m.data.length).toBe(phases[0]!.data.length)
      expect([...m.idx]).toEqual([...phases[0]!.idx])   // one sheet, no second face to z-fight
      for (const { n } of vertices(m)) expect(n[1]!).toBeGreaterThanOrEqual(0)
      for (let k = 8; k < m.data.length; k += STRIDE) expect(m.data[k]).toBe(MAT.silk)
    }
    expect(phases[1]!.data).not.toEqual(phases[0]!.data)   // it waves
  })
})
