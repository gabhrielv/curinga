/** The chess chaos cards as the table knows them: the list comes from the engine (deck.json, written by
 * backend/scripts/chess_view_fixtures.py), the words from the translations and the picture from
 * tools/card-art. Nothing here names a card, so a new one needs no change (wave 1 spec §12.8). */

import { asset } from '../../../app/asset'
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
export const figureOf = (id: string): string => asset(`cards/chess/${baseId(id).replace('chess.', '')}.webp`)

export interface CardWords {
  name: string
  short: string
  /** The line of its face: on an improved card, what it gained. */
  line: string
  /** What it does, in a line. */
  does: string
  /** The whole rule of the card as it came (`improvement` says what a run added to it). */
  rule: string
}

/** A card's words. An improved one carries a "+" on its name. Its `line_up`, when it has one, is what it does now: only a
 * card whose own line the improvement makes untrue needs it. */
export function cardWords(t: (key: string, options?: { defaultValue: string }) => string, id: string): CardWords {
  const say = (part: string) => t(`events.${baseId(id)}.${part}`)
  const line = say('line'), rule = say('rule'), name = named(say('name'), id), short = named(say('short'), id)
  return isUpgraded(id) ? { name, short, line: say('up'), does: t(`events.${baseId(id)}.line_up`, { defaultValue: line }), rule } : { name, short, line, does: line, rule }
}

/** A piece's name at the start of a line. */
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
