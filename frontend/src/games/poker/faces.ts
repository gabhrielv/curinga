import type { TFunction } from 'i18next'
import { CHAOS_CARDS, type ChaosCard, type ChaosText } from '../kit/render/art'

/** What each chaos card's painted face says, in the player's language. */
export function cardFaces(t: TFunction): Record<ChaosCard, ChaosText> {
  return Object.fromEntries(CHAOS_CARDS.map((id) => {
    const key = `poker.table.face.${id.replace('poker.', '')}`
    return [id, { name: t(`${key}.name`), desc: [t(`${key}.line1`), t(`${key}.line2`)] }]
  })) as Record<ChaosCard, ChaosText>
}
