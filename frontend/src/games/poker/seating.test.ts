import { describe, expect, it } from 'vitest'
import { clockwise, feltSpot, rate, rimSpot } from './seating'

describe('seating', () => {
  it('puts the viewer first and the next seats clockwise', () => {
    expect(clockwise(6, 4)).toEqual([4, 5, 0, 1, 2, 3])
    expect(clockwise(3, null)).toEqual([0, 1, 2])
  })

  it('seats the viewer at the bottom, the next seat on the left and the middle seat on top', () => {
    const at = (k: number, n: number) => rimSpot(k, n)
    expect(at(0, 4).top).toBeCloseTo(100)
    expect(at(1, 4).left).toBeLessThan(50) // the viewer's left
    expect(at(2, 4).top).toBeCloseTo(0)
    expect(at(3, 4).left).toBeGreaterThan(50)
    for (let k = 0; k < 6; k++) {
      const { left, top } = at(k, 6)
      expect(left).toBeGreaterThanOrEqual(0)
      expect(left).toBeLessThanOrEqual(100)
      expect(top).toBeGreaterThanOrEqual(0)
      expect(top).toBeLessThanOrEqual(100)
    }
  })

  it('puts bets on the felt between a seat and the center', () => {
    const bet = feltSpot({ left: 0, top: 50 })
    expect(bet.left).toBeGreaterThan(0)
    expect(bet.left).toBeLessThan(50)
    expect(bet.top).toBe(50)
  })

  it('shows stats as rounded percentages once a hand was dealt', () => {
    expect(rate(3, 8)).toBe(38)
    expect(rate(0, 0)).toBeNull()
  })
})
