import { useState } from 'react'
import { BalancePlaque } from '../../design/BalancePlaque'
import { Countdown } from '../../design/Countdown'
import { cx } from '../../design/cx'
import { potLines } from '../../rewards/handLines'
import { FeltAmbient } from '../../table/FeltAmbient'
import { DESK, betPoint, buttonPoint, pct, type Pt, seatPoint, spotlightPoint } from '../../table/geometry'
import { ChaosCartouche } from '../blackjack/ChaosCartouche'
import { ActionBar } from './ActionBar'
import { Board } from './Board'
import { BetStack, DealerDisc, Deck, PotPile } from './FeltPieces'
import { ChaosHand } from './ChaosHand'
import type { LayoutProps } from './PokerTable'
import { SeatPlaque, SpyNote } from './SeatPlaque'
import { fanSide } from './seating'
import { TableCard } from './TableCard'
import { WildChoice } from './WildChoice'

const at = (p: Pt) => {
  const { left, top } = pct(p)
  return { left: `${left}%`, top: `${top}%` }
}
/** How each of my hole cards leans in the fan (seating.fanSide): on the felt, and in the bar while a hand is staged. */
const FELT_TILT = { [-1]: '-rotate-6 translate-x-1.5', 0: '', 1: 'rotate-6 -translate-x-1.5' } as const
const BAR_TILT = { [-1]: '-rotate-6 translate-x-1', 0: '', 1: 'rotate-[5deg] -translate-x-1' } as const

/**
 * The desktop poker table, layout A "Palco" (spec "Mesa de poker: espaço, movimento e vitórias",
 * §3): the table fills the screen, the others sit on the rim with their bets lying on the felt,
 * my cards lie on the felt at the bottom with my hand's name and my chaos cards beside them, and
 * every action is on one bar under the table.
 */
export function DeskTable({ view, names, onAction, deadlines = {}, rewards, toolbar, d, rootRef }: LayoutProps) {
  const { t, format, you, me, held, reveal, staging, order, name, playedBy, spyNotes, spiedMe, spiedIndex, faceUp, marker, deciding, status, board, wilds, complete, live, hole, handRank, inverted, hand, myStaged } = d
  const n = order.length
  const k = (seat: number) => order.indexOf(seat)
  // The disc stays where the staged hand had it until the table returns to the live hand.
  const [button, setButton] = useState(view.button)
  if (!staging && button !== view.button) setButton(view.button)
  const pot = reveal ? reveal.last.pots.reduce((sum, p) => sum + p.amount, 0) : view.pot
  // The pile holds what is in the middle: a staged hand's whole pot, or the live pot without the street's bets.
  const middle = reveal ? pot : view.pot - view.seats.reduce((sum, s) => sum + s.bet, 0)
  const pots = reveal ? reveal.last.pots : view.pots
  // My cards on the felt: the live hand, or mine in the hand being staged, face up (they are mine); the live one waits in the bar.
  const felt: (string | null)[] = staging ? (myStaged?.cards ?? []) : hole
  const feltRank = staging
    ? (myStaged && reveal!.flipped && complete ? t(`poker.hands.${myStaged.rank}`) : null)
    : (handRank && me && !me.folded ? t(`poker.hands.${handRank}`) : null)
  const clock = deciding !== null ? deadlines[String(deciding)] : undefined

  return (
    <div ref={rootRef} data-reward="table" data-hand={hand} data-layout="wide" className="flex flex-col gap-3 overflow-x-clip">
      <div className="flex min-h-11 items-center justify-between gap-6 px-1">
        <p className="flex items-center gap-3 text-sm font-semibold">
          <span>{view.hand_limit ? t('poker.handOf', { hand: view.hand, total: view.hand_limit }) : t('poker.hand', { hand: view.hand })}</span>
          <i aria-hidden className="h-3.5 w-px bg-gold/50" />
          <span>{t('poker.blinds', { small: format(view.blinds.small), big: format(view.blinds.big) })}</span>
        </p>
        <div className="flex items-center gap-3">
          {/* The cards played this hand, each with whose it is; poker announces nothing ahead. */}
          <ChaosCartouche active={view.events.active} pending={[]} names={playedBy} />
          {toolbar}
        </div>
      </div>

      {/* The table box (1200 x 680 in the mockup), as large as the screen allows; the bar sits under it. */}
      <div className="desk-stage relative isolate mx-auto flex w-full flex-col gap-[18px]">
        <div data-reward="stage" className="relative aspect-[30/17] w-full">
          <div aria-hidden className="felt-rail inset-x-[4.1667%] bottom-[7.3529%] top-[10.2941%] rounded-[50%] [--rail:24px]" />
          <div aria-hidden data-reward="oval" className="desk-felt absolute inset-x-[4.1667%] bottom-[7.3529%] top-[10.2941%]" />
          {rewards && <FeltAmbient desk className="inset-x-[4.1667%] bottom-[7.3529%] top-[10.2941%]" />}
          {order.map((seat, i) => (
            <span key={seat} aria-hidden className={cx('turn-spot h-[190px] w-[380px]', !staging && deciding === seat && 'on')} style={at(spotlightPoint(i, n))} />
          ))}
          <div className="absolute z-[5] -translate-x-1/2 -translate-y-1/2 pt-3" style={at(DESK.board)}>
            {/* The deck rides with the board, 66 px left of its first card, whatever the table's size. */}
            <Deck style={{ left: -66, top: 'calc(50% + 6px)' }} />
            <Board cards={board} wilds={wilds} name={name} me={you?.seat ?? null} pending={reveal?.pending ?? null} hand={hand} felt />
          </div>
          {/* The pile stays through the results: its chips fly to the winners from it (PokerRewardLayer). */}
          <PotPile total={pot} middle={middle} pots={pots} style={at(DESK.pot)} />
          {reveal?.results && !(you && (reveal.last.deltas[you.seat] ?? 0) > 0) && (
            <ul aria-hidden className="absolute z-[7] -translate-x-1/2 rounded-xl border border-gold/45 bg-room/85 px-4 py-1.5 text-center text-base font-bold leading-snug"
              style={at({ x: DESK.pot.x, y: DESK.pot.y + 26 })}>
              {potLines(t, reveal.last, names, format).map((line, i) => <li key={i}>{line}</li>)}
            </ul>
          )}
          {order.map((seat, i) => {
            const staged = d.staged(seat)
            const spot = at(seatPoint(i, n))
            if (staged) {
              if (i === 0 && you) return null // my staged cards lie on the felt, not on a plate
              return (
                <div key={seat} className="absolute z-20 -translate-x-1/2 -translate-y-1/2" style={spot}>
                  <SeatPlaque desk seat={staged.seat} name={name(seat)} isTurn={false} hand={hand}
                    faceUp={staged.faceUp} rank={staged.rank} outcome={staged.outcome} />
                </div>
              )
            }
            if (i === 0 && you) return null
            const data = view.seats[seat]!
            return (
              <div key={seat} className="absolute z-20 -translate-x-1/2 -translate-y-1/2" style={spot}>
                <SeatPlaque desk seat={data} name={name(seat)} isTurn={deciding === seat} deadline={deadlines[String(seat)]} hand={hand}
                  faceUp={faceUp(seat)} spiedIndex={spiedIndex(seat)} spyNotes={spyNotes(seat)} marker={marker(seat)} />
              </div>
            )
          })}
          {!staging && order.map((seat, i) => {
            const bet = view.seats[seat]!.bet
            return bet > 0 ? <BetStack key={seat} seat={seat} amount={bet} style={at(betPoint(i, n))} /> : null
          })}
          {k(button) >= 0 && <DealerDisc style={at(buttonPoint(k(button), n))} />}
          {rewards}
        </div>

        {you && me && (
          <section aria-label={t('poker.yourSeat')} className="pointer-events-none absolute inset-0 z-30">
            <div className="absolute inset-x-0 top-0 aspect-[30/17]">
              {/* My cards on the felt; my hand's name to their left and my chaos cards to their right ride with them. */}
              <div className="absolute -translate-x-1/2 -translate-y-1/2" style={at(DESK.myCards)}>
                <div data-reward="my-seat" data-place="felt" className="flex min-h-[118px] min-w-[150px] justify-center">
                  {felt.map((card, i) => (
                    <span key={`${hand}-${i}`} className={FELT_TILT[fanSide(i, felt.length)]}>
                      <TableCard motionKey={`${hand}:me-${i}`} card={card} size="mine" />
                    </span>
                  ))}
                </div>
                {/* Who spied on me this hand, under my live cards (a staged hand is another hand). */}
                {!staging && spiedMe.length > 0 && (
                  <div className="absolute left-1/2 top-full mt-2 flex -translate-x-1/2 flex-col items-center gap-1">
                    {spiedMe.map((note) => <SpyNote key={note.spy} className="whitespace-nowrap">{note.text}</SpyNote>)}
                  </div>
                )}
                {feltRank && (
                  <p data-testid={staging ? undefined : 'hand-name'} data-reward="my-rank"
                    className="absolute right-full top-1/2 mr-4 -translate-y-1/2 font-display text-[26px] leading-tight whitespace-nowrap text-gold-light [text-shadow:0_2px_0_rgb(0_0_0/0.5)]">
                    {feltRank}
                    {inverted && !staging && <span className="text-base text-chaos-mint"> ({t('poker.inverted')})</span>}
                  </p>
                )}
                {/* An open choice grows upward from the bottom of my cards, so it never slides under the bar; on a
                    short screen its solid plate may cover the pot's words while it is open. While I choose my
                    preflop Coringa's card, that choice takes my chaos hand's place, grown the same way. */}
                {onAction && (you.wild_choices
                  ? <WildChoice view={view} onAction={onAction} className="pointer-events-auto absolute bottom-0 left-full ml-6 w-72" />
                  : <ChaosHand view={view} name={name} onAction={onAction}
                    className="pointer-events-auto absolute left-full top-1/2 ml-6 w-56 -translate-y-1/2 data-choosing:top-auto data-choosing:bottom-0 data-choosing:w-72 data-choosing:translate-y-0" />)}
              </div>
            </div>
            {/* The bar may run wider than the table (a short screen makes the table narrow), up to 78rem. */}
            <div className="pointer-events-auto absolute bottom-0 left-1/2 flex h-[78px] w-[min(calc(100vw-5rem),78rem)] -translate-x-1/2 items-center gap-4 rounded-[20px] border border-gold/45 bg-[linear-gradient(var(--color-room-raised),var(--color-room))] px-4 shadow-[0_18px_30px_-18px_#000]">
              {staging && hole.length > 0 && (
                // While a finished hand is staged on the felt, the live hand (I may be deciding in it) waits here.
                <div data-reward="my-seat" data-place="bar" className="flex shrink-0 items-center gap-2">
                  <div className="flex">
                    {hole.map((card, i) => (
                      <span key={`${view.hand}-${i}`} className={BAR_TILT[fanSide(i, hole.length)]}>
                        <TableCard motionKey={`${view.hand}:me-${i}`} card={card} size="sm" />
                      </span>
                    ))}
                  </div>
                  {handRank && !me.folded && (
                    <p data-testid="hand-name" className="font-display text-base whitespace-nowrap text-gold-light">{t(`poker.hands.${handRank}`)}</p>
                  )}
                </div>
              )}
              <div className="flex min-w-0 shrink-0 items-center gap-4">
                <div className="poker-balance">
                  {me.all_in && live && !reveal ? (
                    <p className="font-display text-2xl text-gold-light">{t('poker.allIn')}</p>
                  ) : (
                    <BalancePlaque value={me.chips} held={held} />
                  )}
                </div>
                <p aria-live="polite" className="flex min-h-6 items-center gap-1.5 font-display text-sm whitespace-nowrap text-gold-light">
                  {status}
                  <Countdown className="text-xs" deadline={clock} />
                </p>
              </div>
              {onAction && <ActionBar key={`${view.hand}-${view.street}-${view.current_bet}`} row view={view} you={you} onAction={onAction} />}
            </div>
          </section>
        )}
        {you && me && <div aria-hidden className="h-[78px]" />}
        {!you && (
          <p aria-live="polite" className="min-h-6 text-center font-display text-gold-light">
            {status}
            <Countdown className="ml-2" deadline={clock} />
          </p>
        )}
      </div>
    </div>
  )
}
