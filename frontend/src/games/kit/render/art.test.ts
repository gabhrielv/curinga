import { describe, expect, it } from 'vitest'
import { ATLAS, cardCell } from './art'

const GAME = ['game.first', 'game.second', 'game.third', 'game.fourth']

describe('the card atlas', () => {
  it("every card, the joker, the back and a game's chaos cards have their own cell in the atlas", () => {
    const codes = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'].flatMap((r) => ['S', 'H', 'D', 'C'].map((s) => r + s))
    const all = [...codes, 'joker', 'back', 'chaosBack', ...GAME]
    const cells = all.map((code) => cardCell(code, GAME))
    expect(new Set(cells).size).toBe(all.length)
    for (const c of cells) {
      expect(Number.isInteger(c)).toBe(true)
      expect(c).toBeGreaterThanOrEqual(0)
      expect(c).toBeLessThan(ATLAS.cols * ATLAS.rows)
    }
  })

  it("a game's chaos cards take the cells after the chaos back, in the game's order", () => {
    expect(GAME.map((id) => cardCell(id, GAME))).toEqual([55, 56, 57, 58])
  })

  it('a chaos card the game did not name is no card', () => {
    expect(() => cardCell('poker.spy_card')).toThrow()
    expect(() => cardCell('poker.spy_card', GAME)).toThrow()
  })

  it('refuses a card code it does not know', () => {
    expect(() => cardCell('1X')).toThrow()
  })
})
