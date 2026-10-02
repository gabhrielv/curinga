import { useTranslation } from 'react-i18next'
import type { LastRound } from '../../net/protocol'
import { dealerLine, handLine } from '../../rewards/reveal'

/** The settled round as plain text, for the replay: what the dealer made and what every seat's hands paid. */
export function RoundOutcome({ last, names }: { last: LastRound; names: string[] }) {
  const { t, i18n } = useTranslation()
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  return (
    <section aria-label={t('replay.outcome', { round: last.round })}
      className="rounded-2xl border border-gold/45 bg-room/85 px-4 py-3 text-sm">
      <p className="font-display text-base text-gold-light">{dealerLine(t, last.dealer)}</p>
      <ul className="mt-1 flex flex-col gap-0.5">
        {last.seats.filter((s) => s.bet !== null).map((s) => (
          <li key={s.seat} className="flex flex-wrap gap-x-2">
            <span className="font-bold [overflow-wrap:anywhere]">{names[s.seat] ?? `#${s.seat + 1}`}:</span>
            {s.hands.map((hand, i) => <span key={i} className="text-ivory-dim">{handLine(t, hand, format)}</span>)}
          </li>
        ))}
      </ul>
    </section>
  )
}
