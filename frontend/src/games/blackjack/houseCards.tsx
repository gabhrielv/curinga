import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { HouseCards } from '../../run/pause/cards'
import { named } from '../kit/cardWords'
import { paintedCards } from '../kit/houseCards'
import { cardFaces, cardKey } from './words'

/** The 21's chaos cards for the house's papers. */
export function useHouseCards(): HouseCards {
  const { t } = useTranslation()
  return useMemo(() => paintedCards(cardFaces(t), { name: (id) => named(t(`${cardKey('face', id)}.name`), id), rule: (id) => t(cardKey('rule', id)) }), [t])
}
