import type { HTMLAttributes } from 'react'
import { cx } from './cx'

export type PanelTone = 'night' | 'felt' | 'boss' | 'chaos'

// Tones carry the color-scope rules: boss is the only black+gold surface, chaos the only
// mint+ultraviolet one (DESIGN.md §2).
const TONES: Record<PanelTone, string> = {
  night: 'bg-night/85 border-black/60',
  felt: 'border-black/60 bg-felt bg-[radial-gradient(ellipse_at_center,var(--color-felt)_45%,var(--color-felt-dark))]',
  boss: 'bg-boss border-gold',
  chaos: 'relative bg-night/90 border-chaos-mint neon-glow',
}

export interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  tone?: PanelTone
}

/** A plate on the swirl or the felt: lit top edge, hard drop, no blur. */
export function Panel({ tone = 'night', className, ...rest }: PanelProps) {
  return (
    <div
      data-tone={tone}
      className={cx('rounded-2xl border-2 p-4 shadow-hard inset-shadow-bevel', TONES[tone], className)}
      {...rest}
    />
  )
}
