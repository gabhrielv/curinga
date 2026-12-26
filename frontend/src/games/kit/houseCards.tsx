import type { HouseCards } from '../../run/pause/cards'
import { baseId, isUpgraded } from './cardId'
import { ChaosPicture } from './ChaosPicture'
import type { ChaosFace } from './render/art'

/** From this width on, the words on a card can be read (px). */
const READABLE = 90

/** A game's painted chaos cards for the house's papers. */
export function paintedCards(painted: readonly ChaosFace[], words: Pick<HouseCards, 'name' | 'rule'>): HouseCards {
  const faces = new Map(painted.map((face) => [face.id, face]))
  return {
    ...words,
    brief: words.rule,
    picture: (id, width) => <ChaosPicture face={faces.get(baseId(id)) ?? null} plus={isUpgraded(id)} readable={width >= READABLE} width={width} />,
    back: (width) => <ChaosPicture face={null} width={width} />,
  }
}
