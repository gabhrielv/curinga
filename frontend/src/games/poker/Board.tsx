import { useTranslation } from 'react-i18next'
import { cx } from '../../design/cx'
import { TableCard } from './TableCard'

/**
 * Where a phone card's owner line may spread (Board's `lean`): 88 px centred; leaning, 62 px from
 * 2 px inside the card's edge, so two leaning neighbours keep 8 px apart; or its own 44 px.
 */
const LEAN = {
  both: 'left-1/2 -translate-x-1/2 max-w-[5.5rem] text-center',
  left: 'right-0.5 max-w-[3.875rem] text-right',
  right: 'left-0.5 max-w-[3.875rem] text-left',
  none: 'left-1/2 -translate-x-1/2 max-w-11 text-center',
} as const

/** A seat and the board card it made its wild (`seats[].wild`, or a showdown's `shown[].wild`). */
export interface WildOwner { seat: number; wild: string | null }

/**
 * The five board positions. A card that is somebody's wild wears the chaos ring, with its owners'
 * names (mine first, as "seu curinga"); two seats may choose the same card. On a phone the names
 * share one line under the card, as wide as the free felt beside it, so they never reach the pot
 * line or a neighbour's names; on the desktop felt they stack above it, where the pot's pile never
 * rises. In an all-in run-out, the card about to turn (`pending`) lies face down and rocks until it
 * turns. `felt` is the desktop table's size (72 x 100).
 */
export function Board({ cards, wilds = [], name = (seat) => `#${seat + 1}`, me = null, pending = null, hand = 0, felt = false }: {
  cards: string[]
  wilds?: WildOwner[]
  /** A seat's name, as the table shows it. */
  name?: (seat: number) => string
  /** My seat, or null for a spectator. */
  me?: number | null
  pending?: number | null
  hand?: number
  felt?: boolean
}) {
  const { t } = useTranslation()
  const size = felt ? 'felt' : 'board'
  const owners = (card: string) => wilds.filter((w) => w.wild === card).map((w) => w.seat).sort((a, b) => Number(b === me) - Number(a === me))
  const label = (seat: number) => (seat === me ? t('poker.wildMine') : name(seat))
  const marked = Array.from({ length: 5 }, (_, i) => cards[i] !== undefined && owners(cards[i]!).length > 0)
  // A phone line owns its card's pitch (44 px) and half of each neighbour's that has no names (22 px):
  // that neighbour's own line could only take the other half. It leans toward the free side.
  const lean = (i: number): keyof typeof LEAN => {
    const left = !marked[i - 1], right = !marked[i + 1]
    return left && right ? 'both' : left ? 'left' : right ? 'right' : 'none'
  }
  return (
    <div role="group" aria-label={t('poker.board')} data-reward="board" className={cx('flex justify-center pb-3', felt ? 'gap-3' : 'gap-1 sm:gap-1.5')}>
      {Array.from({ length: 5 }, (_, i) => {
        const card = cards[i]
        if (card) {
          const who = owners(card)
          return (
            <span key={`${hand}-${i}`} data-board-card={card} className="relative">
              <TableCard motionKey={`${hand}:board-${i}`} card={card} size={size} wild={who.length > 0} />
              {who.length > 0 && felt && (
                <span className="absolute bottom-full left-1/2 mb-1 flex w-max max-w-[84px] -translate-x-1/2 flex-col items-center text-xs font-semibold leading-tight text-chaos-mint">
                  {who.map((seat) => <span key={seat} className="max-w-full truncate">{label(seat)}</span>)}
                </span>
              )}
              {who.length > 0 && !felt && (
                <span className={cx('absolute top-full mt-0.5 block w-max truncate text-[0.625rem] font-semibold leading-tight text-chaos-mint', LEAN[lean(i)])}>
                  {who.map(label).join(' · ')}
                </span>
              )}
            </span>
          )
        }
        return i === pending ? (
          <span key={`${hand}-${i}`} className="reward-wobble">
            <TableCard motionKey={`${hand}:board-${i}`} card={null} size={size} />
          </span>
        ) : (
          <span key={`slot-${i}`} aria-hidden data-slot={i}
            className={cx('shrink-0 rounded-md border border-dashed border-gold/40', felt ? 'h-[100px] w-[72px]' : 'h-14 w-10 lg:h-20 lg:w-14')} />
        )
      })}
    </div>
  )
}

/** The pot plaque: the total, then each side pot. */
export function PotPlaque({ total, pots }: { total: number; pots: { amount: number }[] }) {
  const { t, i18n } = useTranslation()
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  if (total === 0) return null
  return (
    <p data-reward="pot" data-amount={total} className="text-center font-display text-base leading-tight text-gold-light">
      {t('poker.pot', { amount: format(total) })}
      {pots.slice(1).map((pot, i) => (
        <span key={i} className="block font-body text-xs font-semibold text-ivory-dim">{t('poker.sidePot', { amount: format(pot.amount) })}</span>
      ))}
    </p>
  )
}
