import type { ButtonHTMLAttributes } from 'react'
import { cx } from './cx'

type Variant = 'primary' | 'red' | 'blue' | 'gold' | 'ghost'
type Size = 'sm' | 'md' | 'lg'

// Text on the colored fills is night: chalk on red/blue fails WCAG AA (DESIGN.md §2).
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-orange text-night border-orange-dark',
  red: 'bg-red text-night border-red-dark',
  blue: 'bg-blue text-night border-blue-dark',
  gold: 'bg-gold text-boss border-gold-dark', // ceremony only: boss, ascension, victory
  ghost: 'bg-ink/10 text-ink border-ink/25',
}

const SIZES: Record<Size, string> = {
  sm: 'px-3 py-1.5 text-sm',
  md: 'px-5 py-2.5 text-base',
  lg: 'px-7 py-3.5 text-xl',
}

export interface BevelButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
}

/**
 * A molded plastic key: lit top edge, dark lip and a hard drop. Pressing sinks it by the
 * height of the drop, so it travels like a real key.
 */
export function BevelButton({ variant = 'primary', size = 'md', className, type = 'button', ...rest }: BevelButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap select-none',
        'rounded-lg border-b-4 font-display font-bold uppercase tracking-wide',
        'shadow-hard inset-shadow-bevel',
        'touch-manipulation transition-[translate,box-shadow] duration-150 ease-snappy',
        'hover:-translate-y-px active:translate-y-1 active:shadow-none',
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
