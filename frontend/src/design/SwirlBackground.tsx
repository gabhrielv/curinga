import { useEffect, useRef, useState } from 'react'
import { usePrefersReducedMotion } from './motion'
import { startSwirl } from './swirl'

// Same colors as the shader, for devices without WebGL (and the first paint).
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
  const canvas = useRef<HTMLCanvasElement>(null)
  // 'pending' keeps the canvas measurable (and transparent) until WebGL answers.
  const [webgl, setWebgl] = useState<'pending' | 'on' | 'off'>('pending')

  useEffect(() => {
    if (!canvas.current) return
    const stop = startSwirl(canvas.current, { still: frozen })
    setWebgl(stop ? 'on' : 'off')
    return () => stop?.()
  }, [frozen])

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-night">
      {webgl !== 'on' && (
        <div
          className="absolute -inset-1/2 animate-swirl opacity-90 motion-reduce:animate-none"
          style={{ background: FALLBACK }}
        />
      )}
      <canvas ref={canvas} hidden={webgl === 'off'} className="absolute inset-0 size-full [image-rendering:pixelated]" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_35%,rgb(0_0_0/0.6))]" />
    </div>
  )
}
