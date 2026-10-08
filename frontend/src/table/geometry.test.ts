import { describe, expect, it } from 'vitest'
import { BOX, DESK, betPoint, buttonPoint, insideFelt, pct, seatPoint, spotlightPoint } from './geometry'

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

describe('desktop table geometry (layout A)', () => {
  it('puts me at the bottom and the others clockwise on the rim', () => {
    expect(seatPoint(0, 6)).toEqual({ x: 600, y: 630 })
    const top = seatPoint(3, 6)
    expect(top.x).toBeCloseTo(600)
    expect(top.y).toBeCloseTo(70)
    expect(seatPoint(1, 6).x).toBeLessThan(600) // seat + 1 sits on my left
    expect(pct({ x: 600, y: 340 })).toEqual({ left: 50, top: 50 })
  })

  it('keeps bets on the felt, clear of the board, for 2 to 6 seats', () => {
    for (let n = 2; n <= 6; n++) {
      for (let k = 0; k < n; k++) {
        const bet = betPoint(k, n)
        expect(insideFelt(bet)).toBe(true)
        expect(Math.abs(bet.x - DESK.board.x) > 216 || Math.abs(bet.y - DESK.board.y) > 66).toBe(true)
      }
    }
  })

  it('puts the dealer disc on the felt near its seat, away from that seat’s bet', () => {
    for (let n = 2; n <= 6; n++) {
      for (let k = 1; k < n; k++) {
        const disc = buttonPoint(k, n)
        expect(insideFelt(disc)).toBe(true)
        expect(dist(disc, betPoint(k, n))).toBeGreaterThan(40)
        expect(dist(disc, seatPoint(k, n))).toBeLessThan(110)
        // never toward the rail: above or below the middle, it sits nearer the middle than its plate
        const seatY = seatPoint(k, n).y
        if (Math.abs(seatY - 350) > 1) expect(Math.abs(disc.y - 350)).toBeLessThan(Math.abs(seatY - 350))
      }
    }
    expect(buttonPoint(0, 4)).toEqual(DESK.myButton)
  })

  it('lights the felt in front of whoever is to act', () => {
    expect(spotlightPoint(0, 4)).toEqual({ x: 600, y: 530 })
    const top = spotlightPoint(2, 4)
    expect(top.y).toBeGreaterThan(seatPoint(2, 4).y)
    expect(top.y).toBeLessThan(BOX.h / 2)
  })
})
