import { useTranslation } from 'react-i18next'
import type { ChessView } from '../../../net/protocol'
import { cardWords, isBoard } from './deck'

export interface Notice {
  /** Who played the card. */
  who?: string
  name: string
  line: string
}

/** The cartouche over the table: the board card at work, or the one announced, and when the next card is
 * dealt. What a personal card does is marked on its player's plate instead. A tap reads the card's rule.
 * `notice` takes its place for as long as it is there: what the table asks of me, or a card just played. */
export function Cartouche({ view, notice, onOpen }: { view: ChessView; notice: Notice | null; onOpen: (id: string) => void }) {
  const { t } = useTranslation()
  const live = view.cards.filter((card) => card.live && isBoard(card.id)), coming = view.cards.find((card) => !card.live)
  const shown = live[0] ?? coming
  const short = (id: string) => cardWords(t, id).short
  const turns = (n: number | null) => t('chess.chaos.turns', { count: n ?? 0 })
  const off = !shown && view.hand.next_deal === null
  const name = live[0] ? `${short(live[0].id)} · ${turns(live[0].turns)}`
    : coming ? t('chess.chaos.announced', { card: short(coming.id) }) : t(off ? 'chess.chaos.pure' : 'chess.chaos.quiet')
  const line = live.length > 1 ? t('chess.chaos.more', { list: live.slice(1).map((card) => `${short(card.id)}, ${turns(card.turns)}`).join('; ') })
    : shown ? cardWords(t, shown.id).line : off ? t('chess.chaos.pureDesc') : t('chess.chaos.nextDeal', { n: view.hand.next_deal })
  const when = !coming || coming.owner === null ? 'next' : coming.owner === view.you?.seat ? 'myNext' : 'theirNext'
  return (
    <>
      <div className="chess-chaos" data-state={notice || shown ? 'on' : 'off'} role="status">
        <div className="chess-chaos-name">
          {notice?.who && <><span className="who">{notice.who}</span><span>:&nbsp;</span></>}
          <span>{notice?.name ?? name}</span>
        </div>
        <div className="chess-chaos-desc">{notice?.line ?? line}</div>
        {!notice && shown && (
          <button type="button" className="chess-chaos-read" onClick={() => onOpen(shown.id)}
            aria-label={t('chess.hand.read', { card: cardWords(t, shown.id).name })} />
        )}
      </div>
      {!off && (
        <div className="chess-next">
          {t(`chess.chaos.${when}`)} <b>{coming ? cardWords(t, coming.id).name : t('chess.chaos.nothing')}</b>
        </div>
      )}
    </>
  )
}
