import { type ReactNode, type RefObject, useRef } from 'react'
import { BalancePlaque } from '../../design/BalancePlaque'
import { Chip } from '../../design/Chip'
import { Countdown } from '../../design/Countdown'
import { cx } from '../../design/cx'
import { DESKTOP, useMedia } from '../../design/useMedia'
import type { ActionPayload, PokerView } from '../../net/protocol'
import { potLines } from '../../rewards/handLines'
import { useTableAmbient } from '../../table/ambient'
import { FeltAmbient } from '../../table/FeltAmbient'
import { useTableMotion } from '../../table/useTableMotion'
import { ChaosCartouche } from '../blackjack/ChaosCartouche'
import { ActionBar } from './ActionBar'
import { ChaosHand } from './ChaosHand'
import { Board, PotPlaque } from './Board'
import { DeskTable } from './DeskTable'
import { SeatPlaque, SpyNote } from './SeatPlaque'
import { fanSide, feltSpot, rimSpot, type Spot } from './seating'
import { type TableData, useTableData } from './tableData'
import { TableCard } from './TableCard'
import { WildChoice } from './WildChoice'

export interface PokerTableProps {
  view: PokerView
  names: string[]
  onAction?: (action: ActionPayload) => void // omitted = read-only (the match is over)
  deadlines?: Record<string, number> // seat -> epoch ms
  /** The reward layer for this table (PokerRewardLayer); omitted, the table is bare and still. */
  rewards?: ReactNode
  /** Controls for the table's header (the pause), right of the hand and blinds. */
  toolbar?: ReactNode
}

/**
 * The oval table of the Salle Privée (spec F2 §7.1, DESIGN.md "Mesa de poker"). From `lg` it is
 * the desktop's layout A (DeskTable): the table fills the screen, my cards lie on the felt and the
 * actions are one bar under it. Below `lg` it is the phone's table: the others on the rim with
 * their bets on their plates, and my cards, hand and turn in my seat bar, pinned to the bottom.
 */
export function PokerTable(props: PokerTableProps) {
  const desktop = useMedia(DESKTOP)
  const d = useTableData(props.view, props.names)
  const root = useRef<HTMLDivElement>(null)
  const live = useRef<HTMLParagraphElement>(null)
  // The motion layer comes with the reward layer; a bare table stays still.
  useTableMotion(root, live, props.view, { enabled: props.rewards !== undefined, staging: d.staging, names: props.names })
  useTableAmbient(root, { desk: desktop, enabled: props.rewards !== undefined })
  return (
    <>
      {desktop ? <DeskTable {...props} d={d} rootRef={root} /> : <PhoneTable {...props} d={d} rootRef={root} />}
      <p ref={live} className="sr-only" aria-live="polite" />
    </>
  )
}

export type LayoutProps = PokerTableProps & { d: TableData; rootRef: RefObject<HTMLDivElement | null> }

const at = (spot: Spot) => ({ left: `${spot.left}%`, top: `${spot.top}%` })
/** How each of my hole cards leans in the fan (seating.fanSide); the middle one of three stands straight. */
const MY_TILT = { [-1]: '-rotate-6 translate-x-1', 0: '', 1: 'rotate-[5deg] -translate-x-1' } as const
// A plate is centered on its spot but kept whole inside the table box (no side scroll at 360 px).
const plateAt = (spot: Spot) => ({
  left: `clamp(3.5rem, ${spot.left}%, calc(100% - 3.5rem))`,
  top: `clamp(3.5rem, ${spot.top}%, calc(100% - 3.5rem))`,
})

function PhoneTable({ view, onAction, deadlines = {}, rewards, toolbar, names, d, rootRef }: LayoutProps) {
  const { t, format, you, me, held, reveal, order, name, playedBy, spyNotes, spiedMe, spiedIndex, faceUp, marker, deciding, status, board, wilds, live, hole, handRank, inverted, hand } = d
  const clock = deciding !== null ? deadlines[String(deciding)] : undefined

  return (
    // minmax(0, 1fr): the column never grows past the page to fit a long name (no side scroll at 360 px).
    // overflow-x: clip: nothing the table moves or scales (a camera push, a light) ever widens the page (no side scroll at 360 px).
    <div ref={rootRef} data-reward="table" data-hand={hand} className="grid grid-cols-[minmax(0,1fr)] gap-3 overflow-x-clip">
      <div data-reward="stage" className="relative flex flex-col gap-2">
        <div className="flex justify-between px-1 text-xs font-semibold sm:text-sm">
          <span>{view.hand_limit ? t('poker.handOf', { hand: view.hand, total: view.hand_limit }) : t('poker.hand', { hand: view.hand })}</span>
          <span>{t('poker.blinds', { small: format(view.blinds.small), big: format(view.blinds.big) })}</span>
          {toolbar}
        </div>
        {/* The cards played this hand, each with whose it is; poker announces nothing ahead. */}
        <ChaosCartouche active={view.events.active} pending={[]} names={playedBy} />

        {/* The oval: plates on the rim, my bet on the felt, the board and the pot in the middle. */}
        <div className="relative isolate mx-auto aspect-[4/5] w-full max-w-[34rem] sm:aspect-[7/5]">
          <div aria-hidden className="felt-rail inset-x-[6%] inset-y-[9%] rounded-[50%/46%]" />
          <div aria-hidden data-reward="oval" className="absolute inset-x-[6%] inset-y-[9%] rounded-[50%/46%] border-2 border-gold bg-[radial-gradient(80%_70%_at_50%_30%,var(--color-felt),var(--color-felt-edge)_80%)] shadow-[inset_0_0_0_5px_var(--color-felt-edge),inset_0_0_0_6px_rgb(212_175_55/0.35),0_18px_30px_-18px_#000]" />
          {rewards && <FeltAmbient desk={false} className="inset-x-[6%] inset-y-[9%] rounded-[50%/46%]" />}
          <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
            {order.map((seat, k) => (
              <span key={`spot-${seat}`} className={cx('turn-spot h-[100px] w-[200px]', !d.staging && deciding === seat && 'on')}
                style={at(feltSpot(rimSpot(k, order.length), 0.3))} />
            ))}
          </div>
          {order.map((seat, k) => {
            const spot = rimSpot(k, order.length)
            const data = view.seats[seat]!
            const staged = d.staged(seat)
            if (staged) {
              return (
                <div key={seat} className="absolute z-10 -translate-x-1/2 -translate-y-1/2" style={plateAt(spot)}>
                  <SeatPlaque seat={staged.seat} name={name(seat)} isTurn={false} hand={hand}
                    faceUp={staged.faceUp} rank={staged.rank} outcome={staged.outcome} />
                </div>
              )
            }
            if (k > 0 || !you) {
              return (
                <div key={seat} className="absolute z-10 -translate-x-1/2 -translate-y-1/2" style={plateAt(spot)}>
                  <SeatPlaque seat={data} name={name(seat)} isTurn={deciding === seat} deadline={deadlines[String(seat)]} hand={hand}
                    faceUp={faceUp(seat)} spiedIndex={spiedIndex(seat)} spyNotes={spyNotes(seat)} marker={marker(seat)} />
                </div>
              )
            }
            // My own bet and marker lie on the felt in front of me.
            const tag = marker(seat)
            return (data.bet > 0 || tag) ? (
              <div key={seat} data-reward="my-bet" data-bet-key={data.bet > 0 ? seat : undefined} data-amount={data.bet}
                className="absolute z-0 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 text-xs font-bold text-gold-light tabular-nums" style={at(feltSpot(spot))}>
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
            <Board cards={board} wilds={wilds} name={name} me={you?.seat ?? null} pending={reveal?.pending ?? null} hand={hand} />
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
            {status}
            <Countdown className="ml-2" deadline={clock} />
          </p>
        )}
        {rewards}
      </div>

      {you && me && (
        // My seat: pinned above the room's gold frame on a phone (DESIGN.md §5).
        <section aria-label={t('poker.yourSeat')}
          className="sticky bottom-5 z-10 flex flex-col gap-2 rounded-2xl border border-gold/45 bg-room p-3 sm:bottom-7">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div data-reward="my-seat" data-place="bar" className="flex shrink-0">
                {hole.map((card, i) => (
                  // Three cards (Três cartas) close up into the room of two, each corner index still showing.
                  <div key={`${view.hand}-${i}`} className={cx(MY_TILT[fanSide(i, hole.length)], hole.length > 2 && i > 0 && '-ml-5')}>
                    <TableCard motionKey={`${view.hand}:me-${i}`} card={card} size="hand" />
                  </div>
                ))}
              </div>
              <div className="min-w-0">
                {handRank && !me.folded && (
                  <p data-testid="hand-name" className="truncate font-display text-lg leading-tight text-gold-light">
                    {t(`poker.hands.${handRank}`)}
                    {inverted && <span className="text-sm text-chaos-mint"> ({t('poker.inverted')})</span>}
                  </p>
                )}
                {/* A long player name truncates; the countdown never does (no side scroll at 360 px). */}
                <p aria-live="polite" className="flex min-w-0 items-center gap-1.5 font-display text-sm text-gold-light">
                  <span className="truncate">{status}</span>
                  <Countdown className="shrink-0 text-xs" deadline={clock} />
                </p>
              </div>
            </div>
            <div className="poker-balance shrink-0">
              {me.all_in && live && !reveal ? (
                // My whole stack is on the felt: the plaque says so instead of showing 0.
                <p className="font-display text-xl text-gold-light">{t('poker.allIn')}</p>
              ) : (
                <BalancePlaque value={me.chips} held={held} />
              )}
            </div>
          </div>
          {/* Who spied on me this hand: a row of its own, so the name never cuts off "você". */}
          {spiedMe.map((note) => <SpyNote key={note.spy} className="self-start max-w-full truncate">{note.text}</SpyNote>)}
          {onAction && <ActionBar key={`${view.hand}-${view.street}-${view.current_bet}`} view={view} you={you} onAction={onAction} />}
          {/* While I choose my preflop Coringa's card, the choice takes my chaos hand's place. */}
          {onAction && (you.wild_choices
            ? <WildChoice view={view} onAction={onAction} />
            : <ChaosHand view={view} name={name} onAction={onAction} />)}
        </section>
      )}
    </div>
  )
}
