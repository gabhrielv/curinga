import { useTranslation } from 'react-i18next'
import { DecoFan } from '../design/DecoFan'
import { PlayingCard } from '../design/PlayingCard'
import type { HandOutcomeView, LastRound, SeatOutcomeView } from '../net/protocol'
import { signed, type RevealStep } from './reveal'

/**
 * The settled round, replayed over the table: the dealer's hole card flips and the draws land, then
 * every hand shows its outcome. A full-size button on top skips to the end (spec §5.2).
 */
export function RoundReveal({ last, seat, names, step, onSkip }: {
  last: LastRound
  seat: number | null
  names: string[]
  step: RevealStep
  onSkip: () => void
}) {
  const { t, i18n } = useTranslation()
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  const dealer = last.dealer
  const dealerLine = dealer.natural ? t('rewards.dealerNatural')
    : dealer.busted ? t('rewards.dealerBust', { total: dealer.total }) : t('rewards.dealer', { total: dealer.total })
  const mine = seat === null ? null : last.seats.find((s) => s.seat === seat) ?? null
  const others = last.seats.filter((s) => s.seat !== seat && s.bet !== null)
  // A push says nothing more; every other hand shows what it paid, the curse included (a cursed win can net 0).
  const handLine = (hand: HandOutcomeView) => [t(`rewards.outcome.${hand.outcome}`),
    ...(hand.cursed ? [t('blackjack.cursed')] : []),
    ...(hand.outcome === 'push' && hand.delta === 0 ? [] : [signed(hand.delta, format)])].join(' · ')
  const seatLine = (s: SeatOutcomeView) =>
    `${names[s.seat] ?? `#${s.seat + 1}`} ${s.delta === 0 ? t('rewards.outcome.push') : signed(s.delta, format)}`
  const summary = [dealerLine, ...(mine ? mine.hands.map(handLine) : []), ...others.map(seatLine)].join('. ')

  return (
    <div data-reward="reveal"
      className="pointer-events-auto absolute inset-0 overflow-hidden bg-[radial-gradient(90%_70%_at_50%_0%,var(--color-felt),var(--color-felt-edge)_80%)] shadow-[inset_0_0_0_4px_var(--color-felt-edge),inset_0_0_0_5px_rgb(212_175_55/0.3)]">
      {step.results && <p role="status" className="sr-only">{summary}</p>}
      <div aria-hidden className="flex flex-col items-center gap-3 p-3 pt-8 sm:p-5 sm:pt-10">
        <div className="relative isolate flex min-h-40 w-full flex-col items-center justify-end gap-2">
          <DecoFan />
          <div className="relative flex -space-x-4">
            {dealer.cards.slice(0, step.shown).map((card, i) => (
              <PlayingCard key={`${i}-${i === 1 && !step.flipped ? 'down' : card}`} card={i === 1 && !step.flipped ? null : card} />
            ))}
          </div>
          <p className={`relative min-h-6 font-display text-ivory ${step.results ? '' : 'invisible'}`}>{dealerLine}</p>
        </div>
        {mine && mine.hands.length > 0 && (
          <div data-reward="my-hands" className={`relative flex flex-wrap justify-center gap-4 pt-20 ${step.results ? '' : 'invisible'}`}>
            {/* The band above my cards where "Blackjack" and the amount land (RewardLayer). */}
            <div data-reward="pops" className="pointer-events-none absolute inset-x-0 top-0 z-10 h-20" />
            {mine.hands.map((hand, i) => (
              <div key={i} className="flex flex-col items-center gap-1">
                <div data-reward="my-hand" className="flex -space-x-6">
                  {hand.cards.map((card, j) => <PlayingCard key={`${card}-${j}`} card={card} size="sm" />)}
                </div>
                <span className="text-sm font-bold text-ivory">{handLine(hand)}</span>
              </div>
            ))}
          </div>
        )}
        {others.length > 0 && (
          <ul className={`flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm font-semibold ${step.results ? '' : 'invisible'}`}>
            {others.map((s) => (
              <li key={s.seat} className={s.delta > 0 ? 'text-gold-light' : s.delta < 0 ? 'text-ivory-dim' : 'text-ivory'}>
                {seatLine(s)}
              </li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" onClick={onSkip}
        className="absolute inset-0 flex cursor-pointer items-end justify-end p-3 text-xs font-semibold text-ivory-dim focus-visible:outline-offset-[-4px]">
        {t('rewards.skip')}
      </button>
    </div>
  )
}
