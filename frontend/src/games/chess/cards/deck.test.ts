import { describe, expect, it } from 'vitest'
import en from '../../../i18n/en.json'
import ptBR from '../../../i18n/pt-BR.json'
import { CHESS_BLOCKS } from '../../../net/protocol'
import { cardWords, DECK, figureOf, isLegendary, rarityOf } from './deck'

/** Runs over the deck as the engine lists it, and names no card: a new one that lacks its words
 * fails here (and one without its picture in scripts/chess-cards.test.mjs), and the message says which. */
const LOCALES = { 'pt-BR': ptBR, en } as const
type Words = Record<string, string | undefined>
const EVERY = DECK.map((card) => [card.id, card] as const)

describe.each(Object.entries(LOCALES))('the words of every card in %s', (_locale, texts) => {
  it.each(EVERY)('%s', (id) => {
    const words = (texts.events.chess as Record<string, Words>)[id.replace('chess.', '')]
    expect(words, 'a block of texts in events.chess').toBeDefined()
    for (const part of ['name', 'short', 'line', 'rule', 'up']) expect(words![part], part).toBeTruthy()
    expect(words!.short!.length, 'the short name fits a plaque on the phone').toBeLessThanOrEqual(12)
    expect(words!.line!.length, 'the line fits the painted card').toBeLessThanOrEqual(52)
  })

  it('has words for each rarity and for each reason a card cannot be played', () => {
    expect(Object.keys(texts.chess.rarity).sort()).toEqual(['common', 'legendary', 'rare'])
    expect(Object.keys(texts.chess.why).sort()).toEqual([...CHESS_BLOCKS].sort())
  })
})

describe('the rarity', () => {
  it('is the engine\'s, also for an upgraded card', () => {
    for (const card of DECK) {
      expect(rarityOf(`${card.id}+`)).toBe(card.rarity)
      expect(isLegendary(card.id)).toBe(card.rarity === 'legendary')
    }
  })
})

describe('an upgraded card', () => {
  it('says its upgrade, and shows the same picture', () => {
    const t = (key: string) => key
    for (const { id } of DECK) {
      expect(cardWords(t, id).rule).toBe(`events.${id}.rule`)
      expect(cardWords(t, `${id}+`)).toEqual({
        name: `events.${id}.name+`, short: `events.${id}.short+`, line: `events.${id}.line`, rule: `events.${id}.rule events.${id}.up`,
      })
      expect(figureOf(`${id}+`)).toBe(figureOf(id))
    }
  })
})
