import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { SUITS, cardName, rankLabel, suitOf } from './cards'
import { cx } from './cx'
import { springs, usePrefersReducedMotion } from './motion'

export type CardSize = 'xs' | 'sm' | 'board' | 'hand' | 'md' | 'felt' | 'mine'

const SIZES: Record<CardSize, { box: string; index: string; pip: string }> = {
  // Face-down cards peeking behind an opponent's plate: 24 x 34 on a phone, 40 x 56 from sm.
  xs: { box: 'h-[2.125rem] w-6 sm:h-14 sm:w-10', index: 'text-[0.625rem] sm:text-xs', pip: 'text-xl max-sm:hidden' },
  sm: { box: 'h-14 w-10', index: 'text-xs', pip: 'text-xl' },
  // The poker board: 40 x 56 on a phone, 56 x 80 on the desktop table.
  board: { box: 'h-14 w-10 lg:h-20 lg:w-14', index: 'text-xs lg:text-sm', pip: 'text-xl lg:text-3xl' },
  // My poker cards in the seat bar: small on a phone, large in the desktop side column.
  hand: { box: 'h-14 w-10 lg:h-24 lg:w-16', index: 'text-xs lg:text-base', pip: 'text-xl lg:text-4xl' },
  md: { box: 'h-20 w-14 sm:h-24 sm:w-16', index: 'text-sm sm:text-base', pip: 'text-3xl sm:text-4xl' },
  // The desktop table (layout A): the board 72 x 100, my cards 84 x 118 on the felt.
  felt: { box: 'h-[100px] w-[72px]', index: 'text-[17px]', pip: 'text-[38px]' },
  mine: { box: 'h-[118px] w-[84px]', index: 'text-[19px]', pip: 'text-[46px]' },
}

const DEALT = { y: 0, rotate: 0, opacity: 1 }
const FROM_SHOE = { y: -24, rotate: -6, opacity: 0 }

export interface PlayingCardProps {
  /** Server card code such as "TH" (ten of hearts); null is a face-down card. */
  card: string | null
  size?: CardSize
  /** False when something else moves the card in (the poker table's motion layer). */
  entrance?: boolean
  /** Carries the cursed-card chaos event: a chaos ring plus the word in the accessible name. */
  cursed?: boolean
  /** The poker wild card: the same chaos ring, named as wild. */
  wild?: boolean
  /** The 21's Curinga (the code "**"): what the joker counts now, on its index in mint. */
  jokerValue?: number
}

/** The 21's Curinga as the server sends it. */
export const JOKER_CODE = '**'

export function PlayingCard({ card, size = 'md', entrance = true, cursed = false, wild = false, jokerValue = 11 }: PlayingCardProps) {
  const { t } = useTranslation()
  const reduceMotion = usePrefersReducedMotion()
  const dims = SIZES[size]
  const motionProps = { initial: reduceMotion || !entrance ? false : FROM_SHOE, animate: DEALT, transition: springs.snap } as const

  if (card === null) {
    return (
      <motion.div
        role="img"
        aria-label={t('cards.faceDown')}
        {...motionProps}
        className={cx(dims.box, 'relative shrink-0 rounded-md border border-gold card-back shadow-[0_2px_0_rgb(0_0_0/0.18),0_8px_14px_-6px_rgb(0_0_0/0.6)]')}
      >
        <span aria-hidden className="absolute inset-1 rounded-sm border border-gold/60" />
      </motion.div>
    )
  }

  if (card === JOKER_CODE) {
    // the Curinga: a chaos card, what it counts on its index in mint and in its name (its middle stays plain:
    // it is a hand's first card, under the others)
    return (
      <motion.div
        role="img"
        aria-label={t('cards.joker', { value: jokerValue })}
        {...motionProps}
        className={cx(dims.box, 'relative shrink-0 rounded-md border border-chaos-mint bg-chaos-ink font-display font-bold text-chaos-mint shadow-[0_2px_0_rgb(0_0_0/0.18),0_8px_14px_-6px_rgb(0_0_0/0.6)]')}
      >
        <span aria-hidden className={cx(dims.index, 'absolute left-1 top-0.5 leading-none tabular-nums')}>{jokerValue}</span>
      </motion.div>
    )
  }

  const suit = suitOf(card)
  const { glyph, red } = SUITS[suit]
  const rank = rankLabel(card)
  const name = cardName(t, card)
  const index = (
    <>
      <span>{rank}</span>
      <span className="font-body">{glyph}</span>
    </>
  )

  return (
    <motion.div
      role="img"
      aria-label={cursed ? t('cards.cursed', { name }) : wild ? t('cards.wild', { name }) : name}
      {...motionProps}
      className={cx(
        dims.box,
        'relative shrink-0 rounded-md border border-gold bg-card font-body font-bold shadow-[0_2px_0_rgb(0_0_0/0.18),0_8px_14px_-6px_rgb(0_0_0/0.6)]',
        red ? 'text-card-red' : 'text-card-black',
        (cursed || wild) && 'ring-2 ring-chaos-uv ring-offset-1 ring-offset-chaos-mint',
      )}
    >
      <span aria-hidden className={cx(dims.index, 'absolute left-1 top-0.5 flex flex-col items-center leading-none')}>
        {index}
      </span>
      <span aria-hidden className={cx(dims.pip, 'absolute inset-0 grid place-items-center font-body leading-none')}>
        {glyph}
      </span>
      {size === 'md' && (
        <span aria-hidden className={cx(dims.index, 'absolute bottom-0.5 right-1 flex rotate-180 flex-col items-center leading-none')}>
          {index}
        </span>
      )}
    </motion.div>
  )
}
