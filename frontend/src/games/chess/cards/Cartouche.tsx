import type { CSSProperties } from 'react'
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
 * dealt; under it, what comes next, a boss's own card included. What a personal card does is marked on its player's plate instead. A tap reads the card's rule.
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
  // three others or more only fit in short: the turns' word is on the line above
  const others = live.slice(1), many = others.length > 2
  const line = others.length ? t('chess.chaos.more', { list: others.map((card) => many ? `${short(card.id)} ${card.turns ?? 0}` : `${short(card.id)}, ${turns(card.turns)}`).join(many ? ', ' : '; ') })
    : shown ? cardWords(t, shown.id).line : off ? t('chess.chaos.pureDesc') : t('chess.chaos.nextDeal', { n: view.hand.next_deal })
  const when = !coming || coming.owner === null ? 'next' : coming.owner === view.you?.seat ? 'myNext' : 'theirNext'
  const title = notice?.name ?? name
  const boss = coming ? undefined : view.boss_card
  return (
    <>
      <div className="chess-chaos" data-state={notice || shown ? 'on' : 'off'} role="status">
        {/* the phone fits a long name in its one row by its length; beside a player's name, it is theirs that gives way */}
        <div className="chess-chaos-name" style={notice?.who ? undefined : { '--letters': title.length } as CSSProperties}>
          {notice?.who && <><span className="who">{notice.who}</span><span>:&nbsp;</span></>}
          <span>{title}</span>
        </div>
        <div className="chess-chaos-desc">{notice?.line ?? line}</div>
        {!notice && shown && (
          <button type="button" className="chess-chaos-read" onClick={() => onOpen(shown.id)}
            aria-label={t('chess.hand.read', { card: cardWords(t, shown.id).name })} />
        )}
      </div>
      {!off && (
        <div className="chess-next">
          {boss
            ? <>{t('chess.chaos.boss', { card: short(boss.card) })} <b>{boss.in_moves > 0 ? t('chess.chaos.in', { count: boss.in_moves }) : t('chess.chaos.now')}</b></>
            : <>{t(`chess.chaos.${when}`)} <b>{coming ? cardWords(t, coming.id).name : t('chess.chaos.nothing')}</b></>}
        </div>
      )}
    </>
  )
}
