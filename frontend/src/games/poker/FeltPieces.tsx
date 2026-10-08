import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { CHIP_BANDS, chipsFor, pileSpot, potChips, stackSpot } from '../../table/chips'

/*
 * What lies on the desktop felt (spec §3): each bet as a stack of clay chips, the pot as a pile,
 * the deck and the dealer disc. The motion layer finds them by their data hooks.
 */

type ChipStyle = CSSProperties & { '--c': string }

/** One clay chip seen from the side. */
function SideChip({ index, left, bottom, color }: { index: number; left: number; bottom: number; color: string }) {
  const style: ChipStyle = { left, bottom, '--c': color }
  return <i data-chip={index} className="felt-chip" style={style} />
}

/** A bet on the felt: chips in columns of seven and the amount beside them, anchored at the stack's foot. */
export function BetStack({ seat, amount, big, style }: { seat: number; amount: number; big: number; style: CSSProperties }) {
  const { i18n } = useTranslation()
  const n = chipsFor(amount, big)
  const columns = Math.ceil(n / 7)
  return (
    <span data-bet-key={seat} data-amount={amount} className="absolute z-[8] size-0" style={style}>
      <span aria-hidden className="absolute bottom-0 left-0 size-0">
        {Array.from({ length: n }, (_, i) => {
          const spot = stackSpot(i)
          return <SideChip key={i} index={i} left={spot.left} bottom={spot.bottom} color={CHIP_BANDS[Math.floor(i / 3) % 3]!} />
        })}
      </span>
      <span className="absolute bottom-0 whitespace-nowrap rounded-full border border-gold/50 bg-felt-edge/90 px-2.5 pt-0.5 text-sm font-bold text-gold-light tabular-nums"
        style={{ left: 22 + (columns - 1) * 30 }}>
        {new Intl.NumberFormat(i18n.language).format(amount)}
      </span>
    </span>
  )
}

/**
 * The pot under the board: "Pote X" (every chip in, the street's bets too), the side pots under it,
 * and a pile of the chips already in the middle; a street's bets join it when they are gathered.
 */
export function PotPile({ total, middle, pots, big, style }: { total: number; middle: number; pots: { amount: number }[]; big: number; style: CSSProperties }) {
  const { t, i18n } = useTranslation()
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  if (total === 0) return null
  const n = potChips(middle, big)
  return (
    <div data-reward="pot" data-amount={total} className="absolute z-[7] size-0" style={style}>
      <span aria-hidden data-reward="pile" className="absolute bottom-0 left-0 size-0">
        {Array.from({ length: n }, (_, i) => {
          const spot = pileSpot(i)
          return <SideChip key={i} index={i} left={spot.left} bottom={spot.bottom} color={CHIP_BANDS[(spot.column + Math.floor(spot.bottom / 8)) % 3]!} />
        })}
      </span>
      <p className="absolute bottom-0 left-[88px] font-display text-[22px] leading-tight whitespace-nowrap text-gold-light">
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
