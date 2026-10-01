import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ChipStack } from './Chip'

export interface BalancePlaqueProps {
  value: number
  /** While a reward plays, the plaque shows the balance before the win, then counts up to `value`. */
  held?: number | null
}

/** The player's balance: a chip stack that grows with it and the number in Limelight. */
export function BalancePlaque({ value, held = null }: BalancePlaqueProps) {
  const { i18n } = useTranslation()
  const format = useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language])
  const shown = held ?? value
  return (
    <span data-reward="balance" className="inline-flex items-end gap-2.5">
      <ChipStack count={5 + Math.floor(Math.max(0, shown - 1000) / 120)} />
      <span className="relative font-display text-2xl leading-none text-gold-light tabular-nums">
        <span
          data-reward="aura"
          aria-hidden
          className="pointer-events-none absolute -inset-4 rounded-full bg-[radial-gradient(closest-side,rgb(255_190_60/0.75),rgb(255_120_20/0.35)_55%,transparent)] opacity-0 blur-[4px]"
        />
        <span className="sr-only">{format.format(value)}</span>
        <span data-testid="balance-value" data-reward="balance-value" aria-hidden className="relative">
          {format.format(shown)}
        </span>
      </span>
    </span>
  )
}
