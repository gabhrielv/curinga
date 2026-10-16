import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { Chip } from '../../design/Chip'
import { betLayout, pileLayout, type PlacedChip } from '../../table/pile'

/*
 * What lies on the desktop felt (spec §3): each bet as towers of Valor chips that add up to it, the pot
 * as a pile of towers that grows with it (DESIGN.md "Chips"), the deck and the dealer disc. The motion
 * layer finds them by their data hooks: every chip carries data-chip (its order) and data-value.
 */

const BET_CHIP = 24
const POT_CHIP = 26

/** Chips placed around an anchor (their tower's foot), drawn in order: later chips cover earlier ones. */
function Chips({ chips, size }: { chips: PlacedChip[]; size: number }) {
  return chips.map((c, i) => (
    <Chip key={i} data-chip={i} data-value={c.value} value={c.value} size={size} rotation={c.rotation} className="felt-chip"
      style={{ left: c.x - size / 2, top: c.y - size / 2 - c.lift }} />
  ))
}

/** A bet on the felt: towers of up to 20 in a row and the amount beside them, anchored at the foot of the first. */
export function BetStack({ seat, amount, style }: { seat: number; amount: number; style: CSSProperties }) {
  const { i18n } = useTranslation()
  const chips = betLayout(amount)
  const right = Math.max(0, ...chips.map((c) => c.x)) + BET_CHIP / 2
  return (
    <span data-bet-key={seat} data-amount={amount} className="absolute z-[8] size-0" style={style}>
      <span aria-hidden className="absolute left-0 top-0 size-0">
        <Chips chips={chips} size={BET_CHIP} />
      </span>
      <span className="absolute -translate-y-1/2 whitespace-nowrap rounded-full border border-gold/50 bg-felt-edge/90 px-2.5 pt-0.5 text-sm font-bold text-gold-light tabular-nums"
        style={{ left: right + 8, top: 2 }}>
        {new Intl.NumberFormat(i18n.language).format(amount)}
      </span>
    </span>
  )
}

/**
 * The pot under the board: a pile of the chips already in the middle (a street's bets join it when they
 * are gathered), and to its right "Pote X" (every chip in, the street's bets too) with the side pots.
 */
export function PotPile({ total, middle, pots, style }: { total: number; middle: number; pots: { amount: number }[]; style: CSSProperties }) {
  const { t, i18n } = useTranslation()
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  if (total === 0) return null
  return (
    <div data-reward="pot" data-amount={total} className="absolute z-[7] size-0" style={style}>
      <span aria-hidden data-reward="pile" className="absolute left-0 top-0 size-0">
        <Chips chips={pileLayout(middle)} size={POT_CHIP} />
      </span>
      <p className="absolute left-[120px] top-0 -translate-y-1/2 font-display text-[22px] leading-tight whitespace-nowrap text-gold-light">
        {t('poker.pot', { amount: format(total) })}
        {pots.slice(1).map((pot, i) => (
          <span key={i} className="block font-body text-xs font-semibold text-ivory-dim">{t('poker.sidePot', { amount: format(pot.amount) })}</span>
        ))}
      </p>
    </div>
  )
}

/** The deck the cards come from, with the burned cards under it. */
export function Deck({ style }: { style?: CSSProperties }) {
  return (
    <div aria-hidden data-reward="deck" className="absolute z-[6] size-0" style={style}>
      {Array.from({ length: 6 }, (_, i) => (
        <i key={i} data-layer={i} className="card-back absolute -left-6 -top-[34px] h-[68px] w-12 rounded-[5px] border border-gold shadow-[0_1px_0_rgb(0_0_0/0.45)]"
          style={{ translate: `0 ${-i * 1.2}px` }} />
      ))}
    </div>
  )
}

/** The dealer's disc, on the felt in front of the button's seat. */
export function DealerDisc({ style }: { style: CSSProperties }) {
  return (
    <span aria-hidden data-reward="dealer"
      className="absolute z-[25] grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full pt-0.5 text-[15px] font-bold text-room shadow-[0_3px_0_rgb(0_0_0/0.45),inset_0_-2px_0_rgb(0_0_0/0.15)] [background:radial-gradient(circle_at_35%_30%,#fffaf0,#e9dfc6_60%,#c9bd9f)]"
      style={style}>
      D
    </span>
  )
}
