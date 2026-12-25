import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { HouseCards } from '../../run/pause/cards'
import { baseId } from '../kit/cardId'
import { CardPicture } from './cards/CardPicture'
import { cardWords } from './cards/deck'

/** The chess chaos cards for the house's papers. */
export function useHouseCards(): HouseCards {
  const { t } = useTranslation()
  return useMemo(() => ({
    name: (id) => cardWords(t, id).name,
    rule: (id) => cardWords(t, baseId(id)).rule,
    brief: (id) => t(`events.${baseId(id)}.desc`),
    picture: (id, width) => <CardPicture id={id} width={width} />,
    back: (width) => <CardPicture id={null} width={width} />,
  }), [t])
}
