import { useTranslation } from 'react-i18next'
import { PlayingCard } from '../../design/PlayingCard'
import type { LastHand } from '../../net/protocol'
import { potLines } from '../../rewards/handLines'

/** The finished hand as a strip of text, for the replay: the board, every shown hand and who took each pot. */
export function HandOutcome({ last, names }: { last: LastHand; names: string[] }) {
  const { t, i18n } = useTranslation()
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  return (
    <section aria-label={t('replay.handOutcome', { hand: last.hand })} className="flex flex-col gap-2 rounded-2xl border border-gold/45 bg-room/85 px-4 py-3 text-sm">
      {last.board.length > 0 && (
        <div className="flex gap-1">
          {last.board.map((card, i) => <PlayingCard key={`${i}-${card}`} card={card} size="sm" wild={i === last.wild_index} />)}
        </div>
      )}
      <ul className="flex flex-col gap-0.5">
        {last.shown.map((shown) => (
          <li key={shown.seat} className="flex flex-wrap gap-x-2">
            <span className="font-bold [overflow-wrap:anywhere]">{names[shown.seat] ?? `#${shown.seat + 1}`}:</span>
            <span className="text-ivory-dim">{t(`poker.hands.${shown.rank}`)}</span>
          </li>
        ))}
      </ul>
      <ul className="font-display text-base text-gold-light">
        {potLines(t, last, names, format).map((line, i) => <li key={i}>{line}</li>)}
      </ul>
    </section>
  )
}
