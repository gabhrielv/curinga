import { describe, expect, it } from 'vitest'
import { betLayout, chipTarget, compose, DENOMINATIONS, FULL_PILE, MAX_CHIPS, pileLayout, towers, type Counts } from './pile'

const sum = (c: Counts) => DENOMINATIONS.reduce((s, d) => s + d * c[d], 0)
const count = (c: Counts) => DENOMINATIONS.reduce((s, d) => s + c[d], 0)
const values = (to: number) => Array.from({ length: to }, (_, i) => i + 1).filter((v) => v <= 2000 || v % 7 === 0)

describe('the chips a value shows', () => {
  it('always add up to the value exactly, the 1s only carrying what the 5s cannot', () => {
    for (const v of [0, ...values(12_000)]) {
      const c = compose(v)
      expect(sum(c), `value ${v}`).toBe(v)
      expect(c[1], `value ${v}`).toBe(v % 5)
    }
  })

  it('grow with the value until the pot is full at 4.000, 120 chips', () => {
    expect(chipTarget(0)).toBe(0)
    expect(chipTarget(30)).toBe(3)
    expect(chipTarget(2000)).toBe(71)
    expect(chipTarget(FULL_PILE)).toBe(MAX_CHIPS)
    expect(chipTarget(12_000)).toBe(MAX_CHIPS)
    for (const v of values(12_000).filter((v) => v % 5 === 0 && v >= 50)) {
      expect(Math.abs(count(compose(v)) - chipTarget(v)), `value ${v}`).toBeLessThanOrEqual(4)
      expect(count(compose(v)), `value ${v}`).toBeLessThanOrEqual(MAX_CHIPS + 4)
    }
  })

  it('never lose more than a few chips as the pot grows', () => {
    let best = 0
    for (let v = 100; v <= 12_000; v += 5) {
      const n = count(compose(v))
      expect(best - n, `value ${v}`).toBeLessThanOrEqual(4)
      best = Math.max(best, n)
    }
  })

  it('use no chip bigger than the value can hold, so a small pot has no big chip', () => {
    expect(compose(30)).toMatchObject({ 25: 0, 100: 0, 500: 0 })
    for (const v of values(12_000)) {
      const c = compose(v)
      for (const d of [25, 100, 500] as const) if (c[d] > 0) expect(d, `value ${v}`).toBeLessThanOrEqual(v / 1.6)
    }
  })

  it('stack like a pyramid: few of the top chip, more of each below, several colors in a big pot', () => {
    const c = compose(2000)
    expect(c[100]).toBeGreaterThan(0)
    expect(c[100]).toBeLessThan(c[25])
    expect(c[25]).toBeLessThanOrEqual(c[5] + 4)
    expect(compose(4000)[500]).toBeGreaterThan(0)
  })

  it('color up past full: the same 120 chips, bigger ones', () => {
    expect(count(compose(12_000))).toBeLessThanOrEqual(MAX_CHIPS + 4)
    expect(compose(12_000)[500]).toBeGreaterThan(compose(FULL_PILE)[500])
  })

  it('takes its own scale for a bet: 30 chips at most, full at 1.000', () => {
    expect(count(compose(1000, { max: 30, full: 1000 }))).toBeLessThanOrEqual(34)
    expect(sum(compose(777, { max: 30, full: 1000 }))).toBe(777)
  })
})

describe('the towers', () => {
  const pot = { 500: 2, 100: 18, 25: 35, 5: 65, 1: 0 } satisfies Counts

  it('stand in one color each, 12, 9, 6 and 3 high, the tallest first', () => {
    const { stand } = towers(pot)
    expect(stand.every((t) => t.height >= 3 && t.height <= 12)).toBe(true)
    expect(stand.map((t) => t.height)).toEqual([...stand.map((t) => t.height)].sort((a, b) => b - a))
    expect(new Set(stand.map((t) => t.height)).size).toBeGreaterThanOrEqual(3) // big, medium and small
  })

  it('lay runs of one or two loose, and shed a few more the bigger the pile, 8 at most', () => {
    const { stand, loose } = towers(pot)
    expect(loose.filter((d) => d === 500)).toHaveLength(2)
    expect(loose.length).toBeLessThanOrEqual(8)
    expect(loose.length).toBeGreaterThanOrEqual(6)
    expect(stand.reduce((s, t) => s + t.height, 0) + loose.length).toBe(120)
    expect(towers({ 500: 0, 100: 0, 25: 2, 5: 2, 1: 0 }).loose).toHaveLength(4)
  })

  it('keep a bet’s stack whole: towers of up to 20, nothing shed', () => {
    const { stand, loose } = towers({ 500: 0, 100: 3, 25: 22, 5: 4, 1: 0 }, { heights: [20], shed: false })
    expect(stand.map((t) => t.height)).toEqual([20, 4, 3])
    expect(loose).toEqual([25, 25])
  })
})

describe('where the chips lie', () => {
  it('draws the pot from the back to the front, every chip once, the same way each time', () => {
    const chips = pileLayout(2000)
    expect(chips).toHaveLength(count(compose(2000)))
    expect(pileLayout(2000)).toEqual(chips)
    const rows = chips.map((c) => c.y)
    expect(rows).toEqual([...rows].sort((a, b) => a - b))
    expect(pileLayout(0)).toEqual([])
  })

  it('stacks a tower 2.5 px a chip and turns each face, never two the same in a row', () => {
    const tower = pileLayout(240).filter((c) => c.x === pileLayout(240)[0]!.x && c.y === pileLayout(240)[0]!.y)
    expect(tower.map((c) => c.lift)).toEqual(tower.map((_, i) => i * 2.5))
    expect(tower.every((c, i) => i === 0 || c.rotation !== tower[i - 1]!.rotation)).toBe(true)
  })

  it('fits the full pot between the board and my cards: 56 px above its foot, 56 below, 230 wide', () => {
    for (const v of [240, 2000, FULL_PILE, 12_000]) {
      const chips = pileLayout(v)
      expect(Math.min(...chips.map((c) => c.y - c.lift - 13)), `value ${v}`).toBeGreaterThanOrEqual(-56)
      expect(Math.max(...chips.map((c) => c.y + 13)), `value ${v}`).toBeLessThanOrEqual(56)
      expect(Math.max(...chips.map((c) => Math.abs(c.x) + 13)), `value ${v}`).toBeLessThanOrEqual(115)
    }
  })

  it('lays the loose chips along the front of the pile, never off to one side', () => {
    for (const v of [240, 396, 2000, FULL_PILE]) {
      const chips = pileLayout(v)
      const spots = new Map<string, number>()
      for (const c of chips) spots.set(`${c.x},${c.y}`, (spots.get(`${c.x},${c.y}`) ?? 0) + 1)
      const loose = chips.filter((c) => c.lift === 0 && spots.get(`${c.x},${c.y}`) === 1 && c.y > Math.min(...chips.map((k) => k.y)) + 4)
      const towersAt = chips.filter((c) => !loose.includes(c))
      const [left, right, front] = [Math.min(...towersAt.map((c) => c.x)), Math.max(...towersAt.map((c) => c.x)), Math.max(...towersAt.map((c) => c.y))]
      expect(loose.length, `value ${v}`).toBeGreaterThan(0)
      for (const c of loose) {
        expect(c.y, `value ${v}`).toBeGreaterThan(front)
        expect(c.y - front, `value ${v}`).toBeLessThanOrEqual(22)
        expect(c.x, `value ${v}`).toBeGreaterThanOrEqual(left - 30)
        expect(c.x, `value ${v}`).toBeLessThanOrEqual(right + 30)
      }
    }
  })

  it('lines a bet up from left to right, its loose chips at the end', () => {
    const chips = betLayout(450)
    expect(sum(chips.reduce((c, chip) => ({ ...c, [chip.value]: c[chip.value] + 1 }), { 500: 0, 100: 0, 25: 0, 5: 0, 1: 0 } as Counts))).toBe(450)
    expect(Math.min(...chips.map((c) => c.x))).toBeGreaterThanOrEqual(0)
    expect(betLayout(0)).toEqual([])
  })
})
