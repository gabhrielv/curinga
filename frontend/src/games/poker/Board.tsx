import { useTranslation } from 'react-i18next'
import { cx } from '../../design/cx'
import { TableCard } from './TableCard'

/** A seat and the board card it made its wild (`seats[].wild`, or a showdown's `shown[].wild`). */
export interface WildOwner { seat: number; wild: string | null }

/**
 * The five board positions. A card that is somebody's wild wears the chaos ring, with its owners'
 * names under it (mine first, as "seu curinga"); two seats may choose the same card. In an all-in
 * run-out, the card about to turn (`pending`) lies face down and rocks until it turns. `felt` is the
 * desktop table's size (72 x 100).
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
  return (
    <div role="group" aria-label={t('poker.board')} data-reward="board" className={cx('flex justify-center pb-3', felt ? 'gap-3' : 'gap-1 sm:gap-1.5')}>
      {Array.from({ length: 5 }, (_, i) => {
        const card = cards[i]
        if (card) {
          const who = owners(card)
          return (
            <span key={`${hand}-${i}`} data-board-card={card} className="relative">
              <TableCard motionKey={`${hand}:board-${i}`} card={card} size={size} wild={who.length > 0} />
              {who.length > 0 && (
                // Under the card on a phone; above it on the desktop felt, where the pot's pile rises under the board.
                <span className={cx('absolute left-1/2 flex w-max -translate-x-1/2 flex-col items-center font-semibold leading-tight text-chaos-mint',
                  felt ? 'bottom-full mb-1 max-w-[84px] text-xs' : 'top-full mt-0.5 max-w-14 text-[0.625rem]')}>
                  {who.map((seat) => (
                    <span key={seat} className="max-w-full truncate">{seat === me ? t('poker.wildMine') : name(seat)}</span>
                  ))}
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
