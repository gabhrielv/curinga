import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DECK, figureOf } from '../src/games/chess/cards/deck'

/** Every chess chaos card has its picture (tools/card-art renders it), small enough for a phone. */
describe('the picture of every chess card', () => {
  it.each(DECK.map((card) => card.id))('%s', (id) => {
    const file = readFileSync(`public${figureOf(id)}`)
    expect(file.subarray(0, 4).toString() + file.subarray(8, 12).toString()).toBe('RIFFWEBP')
    expect(file.length / 1024, 'KB').toBeLessThan(64)
  })
})
