import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { BalancePlaque } from '../../design/BalancePlaque'
import { BevelButton } from '../../design/BevelButton'
import { Chip } from '../../design/Chip'
import { Countdown } from '../../design/Countdown'
import { cx } from '../../design/cx'
import { PlayingCard } from '../../design/PlayingCard'
import type { ActionPayload, PokerView } from '../../net/protocol'
import { potLines } from '../../rewards/handLines'
import { useRewardStore } from '../../rewards/store'
import { ChaosCartouche } from '../blackjack/ChaosCartouche'
import { ActionBar } from './ActionBar'
import { Board, PotPlaque } from './Board'
import { type Marker, SeatPlaque } from './SeatPlaque'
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

/**
 * The oval table of the Salle Privée (spec F2 §7.1, DESIGN.md "Mesa de poker"). The others sit
 * on the rim with their bets on their plates; my cards, my hand and my turn ride in my seat bar
 * next to the actions, pinned to the bottom of a phone and in a side column from lg.
 */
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
  const spiedIndex = (seat: number): number | null =>
    you?.spied && you.spied.seat === seat && view.seats[seat]!.cards === 2 ? (spy?.card ?? 0) : null
  const faceUp = (seat: number): (string | null)[] | undefined => {
    const shown = view.seats[seat]?.hole
    if (shown && shown.length > 0) return shown // replays show every card
    const index = spiedIndex(seat)
    if (index !== null) return [index === 0 ? you!.spied!.card : null, index === 1 ? you!.spied!.card : null]
    return undefined
  }
  const marker = (seat: number): Marker | null =>
    seat === view.button ? 'D' : seat === view.small_blind ? 'SB' : seat === view.big_blind ? 'BB' : null
  const myTurn = you !== null && view.to_act === you.seat

  // A finished hand staged by the reward layer: the table draws that hand on the seats, not the live one.
  const reveal = useRewardStore((s) => s.reveal)
  const shownBy = new Map((reveal?.last.shown ?? []).map((s) => [s.seat, s]))
  const winners = new Set((reveal?.last.pots ?? []).flatMap((p) => p.winners))
  const board = reveal ? reveal.last.board.slice(0, reveal.board) : view.board
  const wild = reveal
    ? (reveal.last.wild_index !== null && reveal.last.wild_index < reveal.board ? reveal.last.wild_index : null)
    : view.wild_index
  // Hand names wait for the whole board: during an all-in run-out they would give the result away.
  const complete = !reveal || reveal.board >= reveal.last.board.length
  const myShown = reveal && you ? shownBy.get(you.seat) : undefined
  const hole = myShown?.cards ?? you?.hole ?? []
  const handRank = reveal && you ? (myShown?.rank ?? null) : (you?.hand_rank ?? null)
  const inverted = reveal ? reveal.last.inverted : view.inverted

  return (
    // minmax(0, 1fr): the column never grows past the page to fit a long name (no side scroll at 360 px).
    <div data-reward="table" className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-6">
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

        {/* The oval: plates on the rim, my bet on the felt, the board and the pot in the middle. */}
        <div className="relative mx-auto aspect-[4/5] w-full max-w-[34rem] sm:aspect-[7/5] lg:aspect-[5/4] lg:max-w-none">
          <div aria-hidden data-reward="oval" className="absolute inset-x-[6%] inset-y-[9%] rounded-[50%/46%] border-2 border-gold bg-[radial-gradient(80%_70%_at_50%_30%,var(--color-felt),var(--color-felt-edge)_80%)] shadow-[inset_0_0_0_5px_var(--color-felt-edge),inset_0_0_0_6px_rgb(212_175_55/0.35),0_18px_30px_-18px_#000]" />
          {order.map((seat, k) => {
            const spot = rimSpot(k, order.length)
            const data = view.seats[seat]!
            if (reveal && (k > 0 || !you)) {
              // The staged hand: stacks as they stood in it, the shown cards turning, the winners lit.
              const shown = shownBy.get(seat)
              const delta = reveal.results ? 0 : (reveal.last.deltas[seat] ?? 0)
              const staged = { ...data, chips: data.chips + data.bet - delta, bet: 0, folded: false, all_in: false, cards: 0,
                eliminated: reveal.results && data.eliminated }
              return (
                <div key={seat} className="absolute z-10 -translate-x-1/2 -translate-y-1/2" style={plateAt(spot)}>
                  <SeatPlaque seat={staged} name={name(seat)} isTurn={false}
                    faceUp={shown ? (reveal.flipped ? shown.cards : [null, null]) : undefined}
                    rank={shown && reveal.flipped && complete ? t(`poker.hands.${shown.rank}`) : undefined}
                    outcome={reveal.results && shown ? (winners.has(seat) ? 'won' : 'lost') : null} />
                </div>
              )
            }
            if (reveal) return null
            if (k > 0 || !you) {
              return (
                <div key={seat} className="absolute z-10 -translate-x-1/2 -translate-y-1/2" style={plateAt(spot)}>
                  <SeatPlaque seat={data} name={name(seat)} isTurn={view.to_act === seat} deadline={deadlines[String(seat)]}
                    faceUp={faceUp(seat)} spiedIndex={spiedIndex(seat)} spyNote={spyNote(seat)} marker={marker(seat)} />
                </div>
              )
            }
            // My own bet and marker lie on the felt in front of me.
            const tag = marker(seat)
            return (data.bet > 0 || tag) ? (
              <div key={seat} data-reward="my-bet" className="absolute z-0 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 text-xs font-bold text-gold-light tabular-nums" style={at(feltSpot(spot))}>
                {data.bet > 0 && <><Chip size={16} />{format(data.bet)}</>}
                {tag && (
                  <span aria-label={t(`poker.markers.${tag}`)}
                    className={cx('grid size-5 place-items-center rounded-full text-[0.6rem] font-bold shadow-[0_2px_0_rgb(0_0_0/0.4)]',
                      tag === 'D' ? 'bg-ivory text-room' : 'border border-gold bg-room text-gold-light')}>
                    {tag}
                  </span>
                )}
              </div>
            ) : null
          })}
          <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 flex-col items-center gap-2">
            <Board cards={board} wildIndex={wild} pending={reveal?.pending ?? null} />
            {reveal?.results && !(you && (reveal.last.deltas[you.seat] ?? 0) > 0) ? (
              <ul aria-hidden className="rounded-xl border border-gold/45 bg-room/85 px-3 py-1 text-center text-xs font-bold leading-snug sm:text-sm">
                {potLines(t, reveal.last, names, format).map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            ) : reveal?.results ? null : reveal ? (
              <PotPlaque total={reveal.last.pots.reduce((sum, p) => sum + p.amount, 0)} pots={reveal.last.pots} />
            ) : (
              <PotPlaque total={view.pot} pots={view.pots} />
            )}
          </div>
        </div>

        {!you && (
          <p aria-live="polite" className="min-h-6 text-center font-display text-gold-light">
            {view.to_act !== null && t('blackjack.waitingFor', { name: name(view.to_act) })}
            {view.to_act !== null && <Countdown className="ml-2" deadline={deadlines[String(view.to_act)]} />}
          </p>
        )}
        {rewards}
      </div>

      {you && me && (
        // My seat: pinned above the room's gold frame on a phone (DESIGN.md §5), a side column from lg.
        <section aria-label={t('poker.yourSeat')}
          className="sticky bottom-5 z-10 flex flex-col gap-2 rounded-2xl border border-gold/45 bg-room p-3 sm:bottom-7 lg:top-4 lg:bottom-auto lg:gap-3 lg:p-4">
          <div className="flex items-center justify-between gap-2 lg:flex-col lg:items-stretch">
            <div className="flex min-w-0 items-center gap-2.5 lg:flex-col lg:gap-1.5">
              <div data-reward="my-seat" className="flex shrink-0">
                {hole.map((card, i) => (
                  <div key={card} data-card={card} className={i === 0 ? '-rotate-6 translate-x-1 lg:translate-x-2' : 'rotate-[5deg] -translate-x-1 lg:-translate-x-2'}>
                    <PlayingCard card={card} size="hand" />
                  </div>
                ))}
              </div>
              <div className="min-w-0 lg:text-center">
                {handRank && complete && (reveal ? myShown !== undefined : !me.folded) && (
                  <p data-testid="hand-name" className="truncate font-display text-lg leading-tight text-gold-light lg:text-2xl">
                    {t(`poker.hands.${handRank}`)}
                    {inverted && <span className="text-sm text-chaos-mint"> ({t('poker.inverted')})</span>}
                  </p>
                )}
                {/* A long player name truncates; the countdown never does (no side scroll at 360 px). */}
                <p aria-live="polite" className="flex min-w-0 items-center gap-1.5 font-display text-sm text-gold-light lg:justify-center lg:text-base">
                  <span className="truncate">
                    {myTurn ? t('blackjack.yourTurn') : view.to_act !== null ? t('blackjack.waitingFor', { name: name(view.to_act) }) : null}
                  </span>
                  {view.to_act !== null && <Countdown className="shrink-0 text-xs" deadline={deadlines[String(view.to_act)]} />}
                </p>
              </div>
            </div>
            <div className="poker-balance shrink-0 lg:self-end">
              {me.all_in && !reveal ? (
                // My whole stack is on the felt: the plaque says so instead of showing 0.
                <p className="font-display text-xl text-gold-light lg:text-3xl">{t('poker.allIn')}</p>
              ) : (
                <BalancePlaque value={me.chips} held={held} />
              )}
            </div>
          </div>
          {onAction && <ActionBar key={`${view.hand}-${view.street}-${view.current_bet}`} view={view} you={you} onAction={onAction} />}
          {onAction && you.chaos_hand.length > 0 && (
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
        </section>
      )}
    </div>
  )
}
