import type { TFunction } from 'i18next'
import { baseId } from '../kit/cardId'
import { type ArtSet, cardCell, type ChaosFace, type ChaosFigure, paintArt } from '../kit/render/art'

/** The poker's chaos cards, by their server ids, in the atlas's order: the first four, then the
 * wave 1 six (cells 59 to 64). */
export const CHAOS_CARDS = [
  'poker.spy_card', 'poker.wild_card', 'poker.inverted_hand', 'poker.three_cards',
  'poker.swap', 'poker.burn', 'poker.gag', 'poker.xray', 'poker.safety_net', 'poker.step_up',
] as const
const FIGURES: ChaosFigure[] = ['spy', 'wild', 'inv', 'three', 'swap', 'burn', 'gag', 'xray', 'net', 'step']
/** The poker's card atlas is 9 cells across: its ten chaos faces end at cell 64. A run's, with the
 * improved cards too, is 11: they end at cell 86. */
export const ATLAS_COLS = 9
export const RUN_ATLAS_COLS = 11

/** The atlas cell of a card code, of "joker", "back", "chaosBack", or of a poker chaos card id; improved,
 * "chaosBack+" and "poker.swap+". */
export const cellOf = (code: string): number => cardCell(code, CHAOS_CARDS)

/** What each chaos card's painted face shows and says, in the player's language. */
export function cardFaces(t: TFunction): ChaosFace[] {
  return CHAOS_CARDS.map((id, i) => {
    const key = `poker.table.face.${id.replace('poker.', '')}`
    return { id, figure: FIGURES[i]!, name: t(`${key}.name`), desc: [t(`${key}.line1`), t(`${key}.line2`)], up: [t(`${key}.up1`), t(`${key}.up2`)] }
  })
}

/** The poker's art: its cards, chips and labels, the chaos faces in the player's language; in a run, the
 * improved cards as well. */
export const pokerArt = (t: TFunction, run = false): Promise<ArtSet> => paintArt(cardFaces(t), run ? { cols: RUN_ATLAS_COLS, plus: true } : { cols: ATLAS_COLS })

/** The Coringa waits for the board (wave 1 spec §11.3): before the flop it is in my hand but not
 * playable, dim, and a tap says why. An upgraded Coringa ("poker.wild_card+") waits too. */
export const waitsForBoard = (id: string, boardCards: number): boolean =>
  boardCards === 0 && baseId(id) === 'poker.wild_card'
