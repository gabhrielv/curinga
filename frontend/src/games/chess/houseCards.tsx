import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { type HouseCards, plainId } from '../../run/pause/cards'
import { CardPicture } from './cards/CardPicture'
import { cardWords } from './cards/deck'

/** The chess chaos cards for the house's papers. */
export function useHouseCards(): HouseCards {
  const { t } = useTranslation()
  return useMemo(() => ({
    name: (id) => cardWords(t, plainId(id)).name,
    rule: (id) => cardWords(t, plainId(id)).rule,
    brief: (id) => t(`events.${plainId(id)}.desc`),
    picture: (id, width) => <CardPicture id={plainId(id)} width={width} />,
    back: (width) => <CardPicture id={null} width={width} />,
  }), [t])
}
