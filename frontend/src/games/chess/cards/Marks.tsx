import { useTranslation } from 'react-i18next'
import type { ChessView } from '../../../net/protocol'
import { playedId } from '../../kit/cardId'
import { cardWords, figureOf, isBoard, turnsOf } from './deck'

/** The personal cards at work for one side, as small figures on its plate, with the turns left of one
 * that lasts. A tap reads the card's rule. */
export function Marks({ view, seat, onOpen }: { view: ChessView; seat: number; onOpen: (id: string) => void }) {
  const { t } = useTranslation()
  const cards = view.cards.filter((card) => card.live && card.owner === seat && !isBoard(card.id))
  if (!cards.length) return null
  return (
    <span className="chess-marks" role="group" aria-label={t(seat === view.you?.seat ? 'chess.hand.marks_mine' : 'chess.hand.marks_theirs')}>
      {cards.map((card, i) => {
        const id = playedId(card), { name } = cardWords(t, id)
        // one that is over with the turn has no count
        const lasts = card.marks > 0 || (card.turns ?? 0) > 1 || (turnsOf(card.id) ?? 0) > 1
        const turns = lasts ? card.turns : null
        return (
          <button key={card.id + i} type="button" className="chess-mark" onClick={() => onOpen(id)}
            aria-label={turns === null ? t('chess.hand.read', { card: name }) : t('chess.hand.atWork', { card: name, count: turns })}>
            <img src={figureOf(card.id)} alt="" width={22} height={22} draggable={false} />
            {turns !== null && <b>{turns}</b>}
          </button>
        )
      })}
    </span>
  )
}
