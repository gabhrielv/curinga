import { type CSSProperties, type ReactNode, useContext, useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Chip } from '../../design/Chip'
import { tock } from '../../audio/sfx'
import { Countdown } from '../../design/Countdown'
import { FrozenClock, useSecondsLeft } from '../../design/useSecondsLeft'
import { cx } from '../../design/cx'
import type { PokerSeatView } from '../../net/protocol'
import { fanSide, rate } from './seating'
import { TableCard } from './TableCard'

export type Marker = 'D' | 'SB' | 'BB'

/** How each hole card behind the plate leans in the fan (seating.fanSide). */
const TILT = { [-1]: '-rotate-6 translate-x-0.5', 0: '', 1: 'rotate-6 -translate-x-0.5' } as const

/** A decision's time (spec F2 §3.4); the ring drains over it. */
export const DECISION_MS = 30_000

/**
 * The ring of gold around the plate whose turn it is, draining with the clock (spec §4.1); in the
 * last five seconds it turns red, and the plate trembles with a tick each second.
 */
function TurnRing({ deadline, late }: { deadline: number; late: boolean }) {
  // When the ring started, measured once: a reload mid-turn starts it part drained.
  const [elapsed] = useState(() => Math.max(0, DECISION_MS - (deadline - Date.now())))
  const style = { '--elapsed': `-${elapsed}ms` } as CSSProperties
  // A paused table holds the ring where it was; it drains on from there when the table resumes.
  const frozen = useContext(FrozenClock) !== null
  return (
    <svg aria-hidden className={cx('turn-ring', late && 'late', frozen && 'frozen')} viewBox="0 0 130 64" preserveAspectRatio="none" style={style}>
      <rect x="2" y="2" width="126" height="60" rx="13" pathLength={100} />
    </svg>
  )
}

/** A spy note's words and whose Espiã it was (one per spy, so the spy's seat keys it). */
export interface SpyNoteText { spy: number; text: string }

/** Who spied whom, in a chaos pill: on the target's plate, or beside my own cards ("X espiou você"). */
export function SpyNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cx('rounded-full border border-chaos-mint bg-chaos-ink px-2 text-[0.7rem] font-semibold text-chaos-text', className)}>
      {children}
    </span>
  )
}

export interface SeatPlaqueProps {
  seat: PokerSeatView
  name: string
  isTurn: boolean
  deadline?: number
  /** Cards shown face up on the plate: a staged showdown's, or the one card the viewer spied. */
  faceUp?: (string | null)[]
  /** Which of faceUp the viewer spied: that card gets the chaos ring. */
  spiedIndex?: number | null
  /** On the target, one per Espiã played on it: "você espiou" (the viewer is the spy) or "X espiou Y". */
  spyNotes?: SpyNoteText[]
  /** The button or blind this seat holds in the hand. */
  marker?: Marker | null
  /** A staged showdown: the name of the hand this seat showed, and whether it won. */
  rank?: string
  outcome?: 'won' | 'lost' | null
  /** The hand on the table; the motion keys of the cards carry it, so a new hand remounts them. */
  hand?: number
  /** The desktop table: a wider plate, and the bet lies on the felt (BetStack) instead of a pill. */
  desk?: boolean
}

/**
 * A player on the rim (DESIGN.md "Mesa de poker"): face-down cards peeking behind the plate (3 with
 * Três cartas), name, chips or status ("escolhendo" while it chooses its Coringa's card), the bet in
 * a pill under the plate, D/SB/BB in a badge on its top corner and the backs of its chaos cards on
 * the opposite bottom one. Tapping the plate opens the public stats in a popover over the felt.
 */
export function SeatPlaque({ seat, name, isTurn, deadline, faceUp, spiedIndex = null, spyNotes = [], marker = null, rank, outcome = null, hand = 0, desk = false }: SeatPlaqueProps) {
  const { t, i18n } = useTranslation()
  const statsId = useId()
  const [open, setOpen] = useState(false)
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  const status = seat.eliminated ? t('poker.out') : seat.folded ? t('poker.folded') : seat.choosing ? t('poker.choosing')
    : seat.all_in ? t('poker.allIn') : null
  const allIn = status !== null && !seat.eliminated && !seat.folded && !seat.choosing
  const cards = faceUp ?? Array<null>(seat.cards).fill(null)
  const showing = faceUp !== undefined && spiedIndex === null // a showdown: every card face up, side by side
  const stat = (count: number) => rate(count, seat.stats.hands)
  const pill = !desk && seat.bet > 0
  const seconds = useSecondsLeft(isTurn ? deadline : undefined)
  const frozen = useContext(FrozenClock) !== null
  const late = seconds !== null && seconds <= 5
  useEffect(() => {
    if (late && seconds !== null && seconds > 0) tock()
  }, [late, seconds])

  return (
    <section aria-label={name} data-seat={seat.seat} className={cx('relative flex flex-col items-center transition-opacity', desk ? 'w-[124px]' : 'w-[5.5rem] sm:w-28',
      (seat.folded || seat.eliminated) && 'opacity-50', outcome === 'lost' && 'opacity-45')}>
      {cards.length > 0 && (
        <div className={cx('relative z-0 flex', showing ? '-mb-2 -space-x-4' : '-mb-3 sm:-mb-5')}>
          {cards.map((card, i) => (
            <span key={`${hand}-${i}`}
              className={cx('block', !showing && TILT[fanSide(i, cards.length)], !showing && cards.length > 2 && i > 0 && '-ml-2 sm:-ml-3.5',
                spiedIndex === i && 'z-10 rounded-md ring-2 ring-chaos-uv ring-offset-1 ring-offset-chaos-mint')}>
              <TableCard motionKey={`${hand}:seat-${seat.seat}-${i}`} card={card} size={showing || desk ? 'sm' : 'xs'} />
            </span>
          ))}
        </div>
      )}
      <div className="relative z-10 w-full">
        <button type="button" aria-expanded={open} aria-controls={statsId} onClick={() => setOpen((v) => !v)}
          className={cx('relative w-full min-h-11 rounded-xl border bg-room px-1.5 py-1 text-center shadow-[0_3px_0_rgb(0_0_0/0.45)]', late && !frozen && 'seat-late',
            pill && 'pb-2.5',
            outcome === 'won' ? 'border-gold-light shadow-[0_0_0_2px_var(--color-gold-light),0_3px_0_rgb(0_0_0/0.45)]'
              : isTurn ? 'border-gold-light shadow-[inset_0_0_0_1px_var(--color-gold-light),0_3px_0_rgb(0_0_0/0.45)]' : 'border-gold/50')}>
          <span className="block truncate text-xs font-bold sm:text-sm">{name}</span>
          <span className={cx('block tabular-nums', allIn ? 'font-display text-sm text-gold-light' : 'text-xs font-bold',
            seat.choosing ? 'text-chaos-mint' : status && !allIn ? 'text-ivory-dim' : 'text-gold-light')}>
            {status ?? format(seat.chips)}
          </span>
          {isTurn && <Countdown deadline={deadline} className="mt-0.5 text-xs" />}
          {isTurn && deadline !== undefined && <TurnRing key={deadline} deadline={deadline} late={late} />}
        </button>
        {marker && (
          <span aria-label={t(`poker.markers.${marker}`)}
            className={cx('absolute -right-2 -top-2 grid size-5 place-items-center rounded-full text-[0.6rem] font-bold shadow-[0_2px_0_rgb(0_0_0/0.4)]',
              marker === 'D' ? 'bg-ivory text-room' : 'border border-gold bg-room text-gold-light',
              desk && marker === 'D' && 'sr-only')}>
            {marker}
          </span>
        )}
        {seat.chaos_hand_size > 0 && (
          // Its chaos cards, face down, on the corner facing the marker: how many is public, which ones are not.
          <span role="img" aria-label={t('blackjack.chaosCards', { count: seat.chaos_hand_size })}
            className="absolute -bottom-1.5 -left-2 flex">
            {Array.from({ length: seat.chaos_hand_size }, (_, i) => (
              <i key={i} className={cx('chaos-back block rounded-[3px] border border-chaos-mint shadow-[0_2px_4px_rgb(0_0_0/0.6)]',
                desk ? 'h-[19px] w-[13px]' : 'h-4 w-[11px]', i === 0 ? '-rotate-[7deg]' : '-ml-[5px] rotate-[8deg]')} />
            ))}
          </span>
        )}
        {pill && (
          <span data-reward="bet" data-bet-key={seat.seat} data-amount={seat.bet}
            className="absolute left-1/2 top-full flex -translate-x-1/2 -translate-y-[45%] items-center gap-1 whitespace-nowrap rounded-full border border-gold/60 bg-felt-edge py-px pr-2 pl-0.5 text-xs font-bold text-gold-light tabular-nums">
            <Chip size={16} />{format(seat.bet)}
          </span>
        )}
      </div>
      {rank && (
        <span className={cx('mt-1.5 rounded-full border px-2 font-display text-xs leading-relaxed whitespace-nowrap',
          outcome === 'won' ? 'border-gold-light bg-[linear-gradient(var(--color-gold-light),var(--color-gold-deep))] text-room' : 'border-gold bg-room text-gold-light')}>
          {rank}
        </span>
      )}
      {spyNotes.map((note, i) => (
        <SpyNote key={note.spy} className={cx('whitespace-nowrap', i > 0 ? 'mt-1' : pill ? 'mt-3.5' : 'mt-1.5')}>{note.text}</SpyNote>
      ))}
      <dl id={statsId} hidden={!open}
        className="absolute left-1/2 top-full z-20 mt-1.5 w-max -translate-x-1/2 rounded-lg border border-gold/60 bg-room px-2 py-1 text-left text-xs shadow-[0_3px_0_rgb(0_0_0/0.45)]">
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
