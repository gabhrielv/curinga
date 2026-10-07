import { useTranslation } from 'react-i18next'
import { PlayingCard } from '../../design/PlayingCard'

/** The five board positions; the wild one wears the chaos ring once it is dealt. */
export function Board({ cards, wildIndex }: { cards: string[]; wildIndex: number | null }) {
  const { t } = useTranslation()
  return (
    <div role="group" aria-label={t('poker.board')} className="flex justify-center gap-1 sm:gap-1.5">
      {Array.from({ length: 5 }, (_, i) =>
        cards[i] ? (
          <PlayingCard key={`${i}-${cards[i]}`} card={cards[i]!} size="sm" wild={i === wildIndex} />
        ) : (
          <span key={i} aria-hidden className="h-14 w-10 shrink-0 rounded-md border border-dashed border-gold/40" />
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
