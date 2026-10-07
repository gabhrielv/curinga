import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { BalancePlaque } from '../../design/BalancePlaque'
import { BevelButton } from '../../design/BevelButton'
import { Chip } from '../../design/Chip'
import { Countdown } from '../../design/Countdown'
import { cx } from '../../design/cx'
import { PlayingCard } from '../../design/PlayingCard'
import type { ActionPayload, PokerView } from '../../net/protocol'
import { useRewardStore } from '../../rewards/store'
import { ChaosCartouche } from '../blackjack/ChaosCartouche'
import { ActionBar } from './ActionBar'
import { Board, PotPlaque } from './Board'
import { SeatPlaque } from './SeatPlaque'
import { clockwise, feltSpot, rimSpot, type Spot } from './seating'

export interface PokerTableProps {
  view: PokerView
  names: string[]
  onAction?: (action: ActionPayload) => void // omitted = read-only (spectator/replay)
  deadlines?: Record<string, number> // seat -> epoch ms
  /** The reward layer for this table (PokerRewardLayer); the live table only, never replays. */
  rewards?: ReactNode
}

const at = (spot: Spot) => ({ left: `${spot.left}%`, top: `${spot.top}%` })
// A plate is centered on its spot but kept whole inside the table box (no side scroll at 360 px).
const plateAt = (spot: Spot) => ({
  left: `clamp(3.5rem, ${spot.left}%, calc(100% - 3.5rem))`,
  top: `clamp(3.5rem, ${spot.top}%, calc(100% - 3.5rem))`,
})

/** The oval table of the Salle Privée (spec F2 §7.1, mockup A). */
export function PokerTable({ view, names, onAction, deadlines = {}, rewards }: PokerTableProps) {
  const { t, i18n } = useTranslation()
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  const you = view.you
  const me = you ? view.seats[you.seat] : undefined
  const held = useRewardStore((s) => s.held)
  const order = clockwise(view.seats.length, you?.seat ?? null)
  const name = (seat: number) => names[seat] ?? `#${seat + 1}`
  const spy = view.spy

  const spyNote = (seat: number): string | undefined => {
    if (!spy || spy.target !== seat) return undefined
    return you && spy.spy === you.seat ? t('poker.spied') : t('poker.spiedBy', { spy: name(spy.spy), target: name(seat) })
  }
  const faceUp = (seat: number): (string | null)[] | undefined => {
    const shown = view.seats[seat]?.hole
    if (shown && shown.length > 0) return shown // replays show every card
    if (you?.spied && you.spied.seat === seat && view.seats[seat]!.cards === 2) {
      const index = spy?.card ?? 0
      return [index === 0 ? you.spied.card : null, index === 1 ? you.spied.card : null]
    }
    return undefined
  }
  const marker = (seat: number) =>
    seat === view.button ? 'D' : seat === view.small_blind ? 'SB' : seat === view.big_blind ? 'BB' : null

  return (
    <div className="flex flex-col gap-3">
      <div data-reward="stage" className="relative flex flex-col gap-2">
        <div className="flex justify-between px-1 text-xs font-semibold sm:text-sm">
          <span>{view.hand_limit ? t('poker.handOf', { hand: view.hand, total: view.hand_limit }) : t('poker.hand', { hand: view.hand })}</span>
          <span className={cx(view.blinds.doubled && 'text-chaos-mint')}>
            {t('poker.blinds', { small: format(view.blinds.small), big: format(view.blinds.big) })}
          </span>
        </div>
        <ChaosCartouche active={view.events.active} pending={view.events.pending} names={names} />
        {view.draft.stake && (
          <p className="self-center rounded-full border border-chaos-mint bg-chaos-ink px-4 py-1 text-center text-xs font-semibold text-chaos-text">
            {t('blackjack.draftStake')}: <b className="text-chaos-mint">{t(`events.${view.draft.stake}.name`)}</b>
          </p>
        )}

        {/* The oval: plates on the rim, bets on the felt, the board and the pot in the middle. */}
        <div className="relative mx-auto aspect-[4/5] w-full max-w-[34rem] sm:aspect-[7/5]">
          <div aria-hidden className="absolute inset-x-[6%] inset-y-[9%] rounded-[50%/46%] border-2 border-gold bg-[radial-gradient(80%_70%_at_50%_30%,var(--color-felt),var(--color-felt-edge)_80%)] shadow-[inset_0_0_0_5px_var(--color-felt-edge),inset_0_0_0_6px_rgb(212_175_55/0.35),0_18px_30px_-18px_#000]" />
          {order.map((seat, k) => {
            const spot = rimSpot(k, order.length)
            const data = view.seats[seat]!
            const bet = feltSpot(spot)
            const tag = marker(seat)
            return (
              <div key={seat}>
                {k > 0 && (
                  <div className="absolute z-10 -translate-x-1/2 -translate-y-1/2" style={plateAt(spot)}>
                    <SeatPlaque seat={data} name={name(seat)} isTurn={view.to_act === seat} deadline={deadlines[String(seat)]}
                      faceUp={faceUp(seat)} spyNote={spyNote(seat)} />
                  </div>
                )}
                {(data.bet > 0 || tag) && (
                  <div className="absolute z-0 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 text-xs font-bold text-gold-light" style={at(bet)}>
                    {data.bet > 0 && <><Chip size={16} />{format(data.bet)}</>}
                    {tag && (
                      <span aria-label={t(`poker.markers.${tag}`)}
                        className="grid size-5 place-items-center rounded-full bg-ivory text-[0.6rem] font-bold text-room shadow-[0_2px_0_rgb(0_0_0/0.4)]">
                        {tag}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )
          })}
          <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 flex-col items-center gap-2">
            <Board cards={view.board} wildIndex={view.wild_index} />
            <PotPlaque total={view.pot} pots={view.pots} />
          </div>
        </div>

        {you && me && (
          <div data-reward="my-seat" className="flex flex-col items-center gap-1">
            <div className="flex">
              {you.hole.map((card, i) => (
                <div key={card} className={i === 0 ? '-rotate-6 translate-x-1.5' : 'rotate-[5deg] -translate-x-1.5'}>
                  <PlayingCard card={card} />
                </div>
              ))}
            </div>
            {you.hand_rank && !me.folded && (
              <p data-testid="hand-name" className="font-display text-lg text-gold-light">
                {t(`poker.hands.${you.hand_rank}`)}{view.inverted && ` (${t('poker.inverted')})`}
              </p>
            )}
          </div>
        )}
        <p aria-live="polite" className="min-h-6 text-center font-display text-gold-light">
          {view.to_act !== null && (you && view.to_act === you.seat ? t('blackjack.yourTurn') : t('blackjack.waitingFor', { name: name(view.to_act) }))}
          {view.to_act !== null && <Countdown className="ml-2" deadline={deadlines[String(view.to_act)]} />}
        </p>
        {rewards}
      </div>

      {you && me && onAction && (
        // Sticks above the room's gold frame (DESIGN.md §5); the balance rides with it.
        <div className="sticky bottom-5 z-10 flex flex-col gap-3 rounded-2xl border border-gold/45 bg-room p-3 sm:bottom-7">
          <div className="flex items-end justify-between gap-3">
            <BalancePlaque value={me.chips} held={held} />
          </div>
          <ActionBar key={`${view.hand}-${view.street}-${view.current_bet}`} view={view} you={you} onAction={onAction} />
          {you.chaos_hand.length > 0 && (
            <div>
              <h3 className="text-sm font-bold">
                {you.legal.includes('discard_card') ? t('blackjack.discardTitle') : t('blackjack.chaosHand')}
              </h3>
              <ul className="mt-1 flex flex-wrap gap-2">
                {you.chaos_hand.map((card, index) => {
                  const canPlay = you.legal.includes('play_card') && you.playable_cards.includes(index)
                  const canDiscard = you.legal.includes('discard_card') && index < you.chaos_hand.length - 1
                  return (
                    <li key={`${card}-${index}`} className="flex items-center gap-2 rounded-lg border border-chaos-mint bg-chaos-ink px-2 py-1">
                      <span className="text-sm font-semibold text-chaos-text">{t(`events.${card}.name`)}</span>
                      {canPlay && <BevelButton size="sm" onClick={() => onAction({ kind: 'play_card', index })}>{t('blackjack.playCard')}</BevelButton>}
                      {canDiscard && <BevelButton size="sm" variant="danger" onClick={() => onAction({ kind: 'discard_card', index })}>{t('blackjack.discard')}</BevelButton>}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
