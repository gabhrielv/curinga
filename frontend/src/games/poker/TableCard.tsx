import type { CSSProperties } from 'react'
import { cx } from '../../design/cx'
import { type CardSize, PlayingCard } from '../../design/PlayingCard'

export interface TableCardProps {
  /** The motion layer's key for this spot: `seat-2-0`, `board-3`, `me-1`. */
  motionKey: string
  /** The card when it is known and up; null is a card face down. */
  card: string | null
  size: CardSize
  wild?: boolean
  className?: string
  style?: CSSProperties
}

/**
 * A poker table card with both faces, so the motion layer can turn it over (table/flip.ts). Only
 * the face up is announced; `tc-down` hides the front (index.css), whatever the browser does with 3D.
 */
export function TableCard({ motionKey, card, size, wild = false, className, style }: TableCardProps) {
  const down = card === null
  return (
    <span data-card-key={motionKey} data-face={card ?? 'back'} data-card={card ?? undefined} style={style}
      className={cx('tc relative block', down && 'tc-down', className)}>
      <span className="tc-in block">
        {card !== null && (
          <span className="tc-front relative block">
            <PlayingCard card={card} size={size} wild={wild} entrance={false} />
            <span aria-hidden className="tc-shine"><i /></span>
            <span aria-hidden className="tc-gloss" />
          </span>
        )}
        <span className={cx('tc-back block', card !== null && 'absolute inset-0')} aria-hidden={down ? undefined : true}>
          <PlayingCard card={null} size={size} entrance={false} />
        </span>
      </span>
    </span>
  )
}
