import { describe, expect, it } from 'vitest'
import { breakdown, DENS, pileItems, type PileStyle } from './piles'

const sum = (b: Record<number, number>) => DENS.reduce((t, d) => t + d * (b[d] ?? 0), 0)

/** Chips within a few hundredths of each other stand in one column (each chip is jittered a little). */
function columns(chips: { p: [number, number, number] }[]): [number, number][] {
  const cols: [number, number][] = []
  for (const c of chips) if (!cols.some(([x, z]) => Math.hypot(x - c.p[0], z - c.p[2]) < 0.05)) cols.push([c.p[0], c.p[2]])
  return cols
}

describe('chip piles', () => {
  it('breaks every amount into chips that add up to it', () => {
    for (const style of ['stack', 'bet', 'pot'] as PileStyle[]) {
      for (let amount = 0; amount <= 5000; amount += 1) expect(sum(breakdown(amount, style))).toBe(amount)
      expect(sum(breakdown(12000, style))).toBe(12000)
    }
  })

  it('keeps 7 columns (9 in the pot) and then grows taller, never one column inside another', () => {
    for (const [style, most] of [['stack', 7], ['pot', 9]] as const) {
      for (const amount of [37, 480, 1500, 2000, 6340, 11000, 12000]) {
        for (const phone of [false, true]) {
          const it = pileItems({ shown: amount, key: '', items: null }, [0, 0], style, 3, [1, 0], phone)
          const cols = columns(it.chips)
          expect(cols.length).toBeLessThanOrEqual(most)
          for (let i = 0; i < cols.length; i++) {
            for (let j = i + 1; j < cols.length; j++) expect(Math.hypot(cols[i]![0] - cols[j]![0], cols[i]![1] - cols[j]![1])).toBeGreaterThan(0.38)
          }
        }
      }
    }
    // a bet lies in short rows, never one column inside another either
    const bet = columns(pileItems({ shown: 1975, key: '', items: null }, [0, 0], 'bet', 3, [1, 0], false).chips)
    for (let i = 0; i < bet.length; i++) for (let j = i + 1; j < bet.length; j++) expect(Math.hypot(bet[i]![0] - bet[j]![0], bet[i]![1] - bet[j]![1])).toBeGreaterThan(0.38)
  })

  it('places the same pile the same way every time', () => {
    const a = pileItems({ shown: 1234, key: '', items: null }, [1, 2], 'stack', 7, [1, 0], false)
    const b = pileItems({ shown: 1234, key: '', items: null }, [1, 2], 'stack', 7, [1, 0], false)
    expect(b.chips).toEqual(a.chips)
  })
})
