import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { type HouseCards, plainId } from '../../run/pause/cards'
import { ChaosPicture } from '../kit/ChaosPicture'
import { cardFaces, cardKey } from './words'

/** From this width on, the words on a card can be read (px). */
const READABLE = 90

/** The 21's chaos cards for the house's papers. */
export function useHouseCards(): HouseCards {
  const { t } = useTranslation()
  return useMemo(() => {
    const faces = new Map(cardFaces(t).map((face) => [face.id, face]))
    return {
      name: (id) => t(`${cardKey('face', id)}.name`),
      rule: (id) => t(cardKey('rule', id)),
      picture: (id, width) => <ChaosPicture face={faces.get(plainId(id))!} readable={width >= READABLE} width={width} />,
      back: (width) => <ChaosPicture face={null} width={width} />,
    }
  }, [t])
}
