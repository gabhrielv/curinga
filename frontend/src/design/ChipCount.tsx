import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { cx } from './cx'
import { EASE_OUT, springs, usePrefersReducedMotion } from './motion'

export interface ChipCountProps {
  value: number
  className?: string
}

/**
 * A live chip or bet number: counts from the previous value and pops when it changes.
 * Screen readers get the final value only, never the frames in between.
 */
export function ChipCount({ value, className }: ChipCountProps) {
  const { i18n } = useTranslation()
  const reduceMotion = usePrefersReducedMotion()
  const format = useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language])
  const count = useMotionValue(value)
  const text = useTransform(() => format.format(Math.round(count.get())))
  const bump = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (count.get() === value) return
    if (reduceMotion) {
      count.jump(value)
      return
    }
    const counting = animate(count, value, { duration: 0.6, ease: EASE_OUT })
    const popping = bump.current ? animate(bump.current, { scale: [1.15, 1] }, springs.pop) : null
    return () => {
      counting.stop()
      popping?.stop()
    }
  }, [count, value, reduceMotion])

  return (
    <span className={cx('inline-block font-bold tabular-nums', className)}>
      <span className="sr-only">{format.format(value)}</span>
      <motion.span ref={bump} aria-hidden className="inline-block">
        {reduceMotion ? format.format(value) : text}
      </motion.span>
    </span>
  )
}
