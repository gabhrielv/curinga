import type { TFunction } from 'i18next'
import { cardCell, type ChaosFace, type ChaosFigure } from '../kit/render/art'

/** The poker's four chaos cards, by their server ids, in the atlas's order. */
export const CHAOS_CARDS = ['poker.spy_card', 'poker.wild_card', 'poker.inverted_hand', 'poker.three_cards'] as const
const FIGURES: ChaosFigure[] = ['spy', 'wild', 'inv', 'three']

/** The atlas cell of a card code, of "joker", "back", "chaosBack", or of a poker chaos card id. */
export const cellOf = (code: string): number => cardCell(code, CHAOS_CARDS)

/** What each chaos card's painted face shows and says, in the player's language. */
export function cardFaces(t: TFunction): ChaosFace[] {
  return CHAOS_CARDS.map((id, i) => {
    const key = `poker.table.face.${id.replace('poker.', '')}`
    return { id, figure: FIGURES[i]!, name: t(`${key}.name`), desc: [t(`${key}.line1`), t(`${key}.line2`)] }
  })
}

/** The Coringa waits for the board (wave 1 spec §11.3): before the flop it is in my hand but not
 * playable, dim, and a tap says why. An upgraded Coringa ("poker.wild_card+") waits too. */
export const waitsForBoard = (id: string, boardCards: number): boolean =>
  boardCards === 0 && id.replace(/\+$/, '') === 'poker.wild_card'
