/** The chess chaos cards as the table knows them: the list comes from the engine (deck.json, written by
 * backend/scripts/chess_view_fixtures.py), the words from the translations and the picture from
 * tools/card-art. Nothing here names a card, so a new one needs no change (wave 1 spec §12.8). */

import { baseId, isUpgraded } from '../../kit/cardId'
import { named } from '../../kit/cardWords'
import deck from './deck.json'

export type Rarity = 'common' | 'rare' | 'legendary'
export interface DeckCard {
  id: string
  rarity: Rarity
  /** It changes the board for both sides. */
  board: boolean
  /** It acts the moment it is played, with no turn of warning. */
  at_once: boolean
  /** How many squares it asks for. */
  count: number
  /** How many turns it lasts; null: until something else ends it. */
  turns: number | null
}

export const DECK = deck.cards as DeckCard[]
const BY_ID = new Map(DECK.map((card) => [card.id, card]))

export const rarityOf = (id: string): Rarity => BY_ID.get(baseId(id))?.rarity ?? 'common'
export const isBoard = (id: string): boolean => BY_ID.get(baseId(id))?.board ?? false
export const turnsOf = (id: string): number | null => BY_ID.get(baseId(id))?.turns ?? null
export const isLegendary = (id: string): boolean => rarityOf(id) === 'legendary'
/** The picture of a card's figure, named as the end of its id. */
export const figureOf = (id: string): string => `/cards/chess/${baseId(id).replace('chess.', '')}.webp`

export interface CardWords { name: string; short: string; line: string; rule: string }

/** A card's words. An upgraded one carries a "+" on its name, and what it gained: the line of its face, and at the end of the rule. */
export function cardWords(t: (key: string) => string, id: string): CardWords {
  const say = (part: string) => t(`events.${baseId(id)}.${part}`)
  const words = { name: say('name'), short: say('short'), line: say('line'), rule: say('rule') }
  return isUpgraded(id) ? { name: named(words.name, id), short: named(words.short, id), line: say('up'), rule: `${words.rule} ${say('up')}` } : words
}

/** A piece's name at the start of a line. */
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
