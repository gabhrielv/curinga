import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Countdown } from '../../design/Countdown'
import { cx } from '../../design/cx'
import { PlayingCard } from '../../design/PlayingCard'
import type { PokerSeatView } from '../../net/protocol'
import { rate } from './seating'

export interface SeatPlaqueProps {
  seat: PokerSeatView
  name: string
  isTurn: boolean
  deadline?: number
  /** Cards shown face up on the plate: a replay's, or the one card the viewer spied. */
  faceUp?: (string | null)[]
  /** "você espiou" (the viewer is the spy) or "X espiou Y" (everyone else), on the target. */
  spyNote?: string
}

/** An opponent on the rim: name, chips or status, face-down cards, and the public stats on tap. */
export function SeatPlaque({ seat, name, isTurn, deadline, faceUp, spyNote }: SeatPlaqueProps) {
  const { t, i18n } = useTranslation()
  const statsId = useId()
  const [open, setOpen] = useState(false)
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  const status = seat.eliminated ? t('poker.out') : seat.folded ? t('poker.folded') : seat.all_in ? t('poker.allIn') : null
  const cards = faceUp ?? Array<null>(seat.cards).fill(null)
  const stat = (count: number) => rate(count, seat.stats.hands)

  return (
    <section aria-label={name} className={cx('flex w-[5.5rem] flex-col items-center gap-1 sm:w-28', (seat.folded || seat.eliminated) && 'opacity-50')}>
      {cards.length > 0 && (
        <div className="flex -space-x-5">
          {cards.map((card, i) => <PlayingCard key={`${card}-${i}`} card={card} size="sm" wild={false} />)}
        </div>
      )}
      <button type="button" aria-expanded={open} aria-controls={statsId} onClick={() => setOpen((v) => !v)}
        className={cx('w-full min-h-11 rounded-xl border bg-room px-1.5 py-1 text-center',
          isTurn ? 'border-gold-light shadow-[inset_0_0_0_1px_var(--color-gold-light)]' : 'border-gold/50')}>
        <span className="block truncate text-xs font-bold sm:text-sm">{name}</span>
        <span className={cx('block text-xs font-bold tabular-nums', status ? 'text-ivory-dim' : 'text-gold-light')}>
          {status ?? format(seat.chips)}
        </span>
        {isTurn && <Countdown deadline={deadline} className="mt-0.5 text-xs" />}
      </button>
      {spyNote && <span className="rounded-full border border-chaos-mint bg-chaos-ink px-2 text-[0.7rem] font-semibold text-chaos-text">{spyNote}</span>}
      {seat.chaos_hand_size > 0 && <span className="text-[0.7rem] text-chaos-mint">{t('blackjack.chaosCards', { count: seat.chaos_hand_size })}</span>}
      <dl id={statsId} hidden={!open} className="w-max rounded-lg border border-gold/45 bg-room px-2 py-1 text-left text-xs">
        <dt className="sr-only">{t('poker.stats.title', { name })}</dt>
        {(['vpip', 'pfr', 'showdowns'] as const).map((key) => (
          <div key={key} className="flex justify-between gap-3">
            <dt className="text-ivory-dim">{t(`poker.stats.${key}`)}</dt>
            <dd className="font-bold tabular-nums">{stat(seat.stats[key]) === null ? '–' : `${stat(seat.stats[key])}%`}</dd>
          </div>
        ))}
        <div className="text-ivory-dim">{t('poker.stats.hands', { count: seat.stats.hands })}</div>
      </dl>
    </section>
  )
}
