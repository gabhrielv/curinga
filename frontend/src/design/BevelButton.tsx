import type { ButtonHTMLAttributes } from 'react'
import { cx } from './cx'

type Variant = 'primary' | 'secondary' | 'danger' | 'ceremony'
type Size = 'sm' | 'tight' | 'md' | 'lg'

// One primary per screen. Text on the gold fill is lacquer (13.7:1); gold-light on lacquer 13.7:1
// (DESIGN.md §2). Ceremony is black + #ffc000, for victory, boss and ascension only.
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-[linear-gradient(var(--color-gold-light),var(--color-gold-deep))] text-room border-gold-light',
  secondary: 'bg-room text-gold-light border-gold',
  danger: 'bg-room text-bordeaux-light border-bordeaux-light',
  ceremony: 'bg-ceremony text-boss border-ceremony',
}

const SIZES: Record<Size, string> = {
  sm: 'px-4 py-1.5 text-sm',
  // Three buttons in a row on a 360 px phone (the poker action bar).
  tight: 'px-2 py-1 text-sm',
  md: 'px-6 py-2.5 text-base',
  lg: 'px-8 py-3 text-lg',
}

export interface BevelButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
}

/** A lacquered pill: gold leaf or lacquer with a gold rule. Pressing sinks it a little. */
export function BevelButton({ variant = 'primary', size = 'md', className, type = 'button', ...rest }: BevelButtonProps) {
  return (
    <button
      type={type}
      data-variant={variant}
      className={cx(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap select-none',
        'rounded-full border font-body font-bold tracking-wide',
        'shadow-[0_3px_0_rgb(0_0_0/0.45)]',
        'touch-manipulation transition-[translate,box-shadow] duration-150 ease-snappy',
        'hover:-translate-y-px active:translate-y-0.5 active:shadow-none',
        'disabled:pointer-events-none disabled:opacity-40',
        'min-h-11 min-w-11',
        SIZES[size],
        VARIANTS[variant],
        className,
      )}
      {...rest}
    />
  )
}
