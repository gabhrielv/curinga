import { useTranslation } from 'react-i18next'
import { PlayingCard } from '../../design/PlayingCard'

/**
 * The five board positions; the wild one wears the chaos ring once it is dealt. In an all-in
 * run-out, the card about to turn (`pending`) lies face down and rocks until it turns.
 */
export function Board({ cards, wildIndex, pending = null }: { cards: string[]; wildIndex: number | null; pending?: number | null }) {
  const { t } = useTranslation()
  return (
    <div role="group" aria-label={t('poker.board')} data-reward="board" className="flex justify-center gap-1 pb-3 sm:gap-1.5">
      {Array.from({ length: 5 }, (_, i) =>
        cards[i] ? (
          <span key={`${i}-${cards[i]}`} data-card={cards[i]} className="relative">
            <PlayingCard card={cards[i]!} size="board" wild={i === wildIndex} />
            {i === wildIndex && (
              <span aria-hidden className="absolute left-1/2 top-full mt-0.5 -translate-x-1/2 text-[0.625rem] font-semibold whitespace-nowrap text-chaos-mint">
                {t('cards.wildTag')}
              </span>
            )}
          </span>
        ) : i === pending ? (
          <span key={`${i}-pending`} className="reward-wobble">
            <PlayingCard card={null} size="board" />
          </span>
        ) : (
          <span key={i} aria-hidden className="h-14 w-10 shrink-0 rounded-md border border-dashed border-gold/40 lg:h-20 lg:w-14" />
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
    <p data-reward="pot" className="text-center font-display text-base leading-tight text-gold-light">
      {t('poker.pot', { amount: format(total) })}
      {pots.slice(1).map((pot, i) => (
        <span key={i} className="block font-body text-xs font-semibold text-ivory-dim">{t('poker.sidePot', { amount: format(pot.amount) })}</span>
      ))}
    </p>
  )
}
