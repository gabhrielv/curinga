import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { HouseCards } from '../../run/pause/cards'
import { baseId } from '../kit/cardId'
import { named } from '../kit/cardWords'
import { paintedCards } from '../kit/houseCards'
import { cardFaces } from './faces'

/** The poker's chaos cards for the house's papers. */
export function useHouseCards(): HouseCards {
  const { t } = useTranslation()
  return useMemo(() => paintedCards(cardFaces(t), {
    name: (id) => named(t(`events.${baseId(id)}.name`), id),
    rule: (id) => t(`poker.table.rule.${baseId(id).replace('poker.', '')}`),
  }), [t])
}
