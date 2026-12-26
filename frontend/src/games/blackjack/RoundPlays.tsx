import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { BlackjackView } from '../../net/protocol'
import { playedId } from '../kit/cardId'
import { named } from '../kit/cardWords'
import { cardKey, makeWords } from './words'

/** This round's chaos cards on the desktop table, in the order played: who, on which hand, what it does.
 * The table's rules are in the cartouche above. */
export function RoundPlays({ view, names }: { view: BlackjackView; names: string[] }) {
  const { t } = useTranslation()
  const words = useMemo(() => makeWords(t, String), [t])
  const plays = view.plays.filter((p) => !view.events.active.some((e) => e.id === p.id && e.owner === p.owner))
  if (!plays.length) return null
  return (
    <ul aria-label={t('blackjack.plays')} className="flex flex-col items-center gap-1 text-center text-xs text-chaos-text">
      {plays.map((p, i) => {
        const who = `${named(t(`${cardKey('face', p.id)}.name`), playedId(p))} · ${p.owner === view.you?.seat ? words.me : names[p.owner] ?? '?'}`
        const split = p.hand !== null && (view.seats[p.owner]?.hands.length ?? 0) > 1
        return (
          <li key={i} aria-label={who} className="rounded-full border border-chaos-mint/60 bg-chaos-ink px-4 py-1">
            <b className="text-chaos-mint">{who}</b>{split && ` · ${t('blackjack.table.hand', { n: p.hand! + 1 })}`}: {words.does(playedId(p), p.params)}
          </li>
        )
      })}
    </ul>
  )
}
