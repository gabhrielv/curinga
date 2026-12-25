import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { type HouseCards, plainId } from '../../run/pause/cards'
import { paintedCards } from '../kit/houseCards'
import { cardFaces } from './faces'

/** The poker's chaos cards for the house's papers. */
export function useHouseCards(): HouseCards {
  const { t } = useTranslation()
  return useMemo(() => paintedCards(cardFaces(t), {
    name: (id) => t(`events.${plainId(id)}.name`),
    rule: (id) => t(`poker.table.rule.${plainId(id).replace('poker.', '')}`),
  }), [t])
}
