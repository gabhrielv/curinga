import type { HTMLAttributes } from 'react'
import { cx } from './cx'

export type PanelTone = 'room' | 'felt' | 'boss' | 'chaos'

// Tones carry the color-scope rules: boss is the only black + ceremony-gold surface, chaos the
// only mint + ultraviolet one (DESIGN.md §2).
const TONES: Record<PanelTone, string> = {
  room: 'bg-room/85 border-gold/45 shadow-[inset_0_0_0_4px_var(--color-room),inset_0_0_0_5px_rgb(212_175_55/0.25)]',
  felt: 'border-gold bg-[radial-gradient(80%_60%_at_50%_10%,var(--color-felt),var(--color-felt-edge)_75%)]',
  boss: 'bg-boss border-ceremony',
  chaos: 'bg-chaos-ink border-chaos-mint',
}

export interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  tone?: PanelTone
}

/** A plate in the room: lacquer with a double gold rule, or felt, boss and chaos surfaces. */
export function Panel({ tone = 'room', className, ...rest }: PanelProps) {
  return <div data-tone={tone} className={cx('rounded-2xl border p-4', TONES[tone], className)} {...rest} />
}
