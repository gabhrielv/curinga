import { describe, expect, it } from 'vitest'
import { ATLAS, CHAOS_CARDS, cardCell } from './art'

describe('the card atlas', () => {
  it('every card, the joker, the back and the four chaos cards have their own cell in the atlas', () => {
    const codes = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'].flatMap((r) => ['S', 'H', 'D', 'C'].map((s) => r + s))
    const all = [...codes, 'joker', 'back', 'chaosBack', ...CHAOS_CARDS]
    const cells = all.map(cardCell)
    expect(new Set(cells).size).toBe(all.length)
    for (const c of cells) {
      expect(Number.isInteger(c)).toBe(true)
      expect(c).toBeGreaterThanOrEqual(0)
      expect(c).toBeLessThan(ATLAS.cols * ATLAS.rows)
    }
  })

  it('refuses a card code it does not know', () => {
    expect(() => cardCell('1X')).toThrow()
  })
})
