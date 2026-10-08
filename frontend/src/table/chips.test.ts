import { describe, expect, it } from 'vitest'
import { chipsFor, potChips, stackSpot, pileSpot } from './chips'

describe('chip counts', () => {
  it('grows a bet’s stack with its size in big blinds, from 1 to 14 chips', () => {
    expect(chipsFor(10, 20)).toBe(2) // a small blind
    expect(chipsFor(20, 20)).toBe(4) // a big blind
    expect(chipsFor(80, 20)).toBe(7)
    expect(chipsFor(600, 20)).toBe(11)
    expect(chipsFor(2000, 20)).toBe(14)
    expect(chipsFor(1, 20)).toBe(2)
    expect(chipsFor(0, 20)).toBe(0)
    expect(chipsFor(80, 0)).toBe(1) // no blinds known: one chip
  })

  it('piles the pot at 2.6 chips per stack chip, 36 at most', () => {
    expect(potChips(0, 20)).toBe(0)
    expect(potChips(30, 20)).toBe(10) // 4 chips for the blinds, x 2.6
    expect(potChips(1_000_000, 20)).toBe(36)
  })

  it('stacks in columns of seven and piles in five columns from the middle out', () => {
    expect(stackSpot(0)).toEqual({ left: -14, bottom: 0 })
    expect(stackSpot(8)).toEqual({ left: 16, bottom: 4 })
    expect([0, 1, 2, 3, 4].map((i) => pileSpot(i).left)).toEqual([-14, -44, 16, -74, 46])
    expect(pileSpot(5).bottom).toBe(4)
  })
})
