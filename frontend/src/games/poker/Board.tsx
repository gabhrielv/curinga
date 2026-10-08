import { useTranslation } from 'react-i18next'
import { cx } from '../../design/cx'
import { TableCard } from './TableCard'

/**
 * The five board positions; the wild one wears the chaos ring once it is dealt. In an all-in
 * run-out, the card about to turn (`pending`) lies face down and rocks until it turns. `felt` is
 * the desktop table's size (72 x 100).
 */
export function Board({ cards, wildIndex, pending = null, hand = 0, felt = false }: {
  cards: string[]; wildIndex: number | null; pending?: number | null; hand?: number; felt?: boolean
}) {
  const { t } = useTranslation()
  const size = felt ? 'felt' : 'board'
  return (
    <div role="group" aria-label={t('poker.board')} data-reward="board" className={cx('flex justify-center pb-3', felt ? 'gap-3' : 'gap-1 sm:gap-1.5')}>
      {Array.from({ length: 5 }, (_, i) =>
        cards[i] ? (
          <span key={`${hand}-${i}`} className="relative">
            <TableCard motionKey={`${hand}:board-${i}`} card={cards[i]!} size={size} wild={i === wildIndex} />
            {i === wildIndex && (
              <span aria-hidden className="absolute left-1/2 top-full mt-0.5 -translate-x-1/2 text-[0.625rem] font-semibold whitespace-nowrap text-chaos-mint">
                {t('cards.wildTag')}
              </span>
            )}
          </span>
        ) : i === pending ? (
          <span key={`${hand}-${i}`} className="reward-wobble">
            <TableCard motionKey={`${hand}:board-${i}`} card={null} size={size} />
          </span>
        ) : (
          <span key={`slot-${i}`} aria-hidden data-slot={i}
            className={cx('shrink-0 rounded-md border border-dashed border-gold/40', felt ? 'h-[100px] w-[72px]' : 'h-14 w-10 lg:h-20 lg:w-14')} />
        ),
      )}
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
