import { useEffect, useRef, useState } from 'react'
import { cx } from './cx'
import { usePrefersReducedMotion } from './motion'
import { startSwirl } from './swirl'

// Same colors as the shader, for devices without WebGL, after a lost context, and on first paint.
const FALLBACK =
  'conic-gradient(from 0deg, var(--color-swirl-a), var(--color-swirl-b), var(--color-swirl-c), var(--color-swirl-b), var(--color-swirl-a))'

export interface SwirlBackgroundProps {
  /** Force a still frame; defaults to the reduced-motion preference. */
  still?: boolean
}

/** Balatro-like painted vortex behind everything. Decorative, fixed, never takes input. */
export function SwirlBackground({ still }: SwirlBackgroundProps) {
  const reduceMotion = usePrefersReducedMotion()
  const frozen = still ?? reduceMotion
  const host = useRef<HTMLDivElement>(null)
  const [webgl, setWebgl] = useState(false)

  useEffect(() => {
    if (!host.current) return
    const stop = startSwirl(host.current, { still: frozen, onLost: () => setWebgl(false) })
    setWebgl(stop !== null)
    return () => stop?.()
  }, [frozen])

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-night">
      {!webgl && (
        <div className={cx('absolute -inset-1/2 opacity-90', !frozen && 'animate-swirl')} style={{ background: FALLBACK }} />
      )}
      <div ref={host} className="absolute inset-0" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_35%,rgb(0_0_0/0.6))]" />
    </div>
  )
}
