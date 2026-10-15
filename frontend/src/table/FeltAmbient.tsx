import { useEffect, useRef } from 'react'
import { cx } from '../design/cx'
import { prefersReducedMotion } from '../design/motion'
import { useStill } from './ambient'
import { useSlowFrames, useWatchFrames } from './slowFrames'

/** Dust in the lamp's light: at most 48 motes, desktop only (spec §5). */
function Dust() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current
    const g = el?.getContext('2d')
    if (!el || !g || prefersReducedMotion()) return
    const motes = Array.from({ length: 48 }, () => ({
      x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.3, vx: (Math.random() * 2 - 1) * 0.0004, vy: -0.0002 - Math.random() * 0.0005, ph: Math.random() * 6.28,
    }))
    // Sized when the felt changes size, never per frame: reading the layout and resetting the
    // canvas each frame cost a forced layout and a new bitmap 60 times a second.
    let w = 0, h = 0
    const fit = () => {
      w = el.width = el.clientWidth
      h = el.height = el.clientHeight
    }
    fit()
    const resize = new ResizeObserver(fit)
    resize.observe(el)
    let frame = 0
    let last: number | null = null
    const draw = (t: number) => {
      frame = requestAnimationFrame(draw)
      // Steps in 60 Hz frames, so a 120 Hz screen floats the dust no faster (and a stall never jumps it far).
      const step = last === null ? 1 : Math.min(3, (t - last) / (1000 / 60))
      last = t
      g.clearRect(0, 0, w, h)
      for (const m of motes) {
        m.x += m.vx * step
        m.y += m.vy * step
        if (m.y < -0.05) { m.y = 1.05; m.x = Math.random() }
        if (m.x < -0.05) m.x = 1.05
        if (m.x > 1.05) m.x = -0.05
        // Brighter in the lamp's pool, near the top middle of the felt.
        const near = Math.max(0, 0.42 - Math.hypot((m.x - 0.5) * 1.3, (m.y - 0.3) * 1.1))
        const a = near * 0.8 * (0.6 + 0.4 * Math.sin(t * 0.0012 + m.ph))
        if (a <= 0.01) continue
        g.fillStyle = `rgba(255,240,205,${a.toFixed(3)})`
        g.beginPath()
        g.arc(m.x * w, m.y * h, m.r, 0, 6.283)
        g.fill()
      }
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
    }
  }, [])
  return <canvas ref={canvas} className="absolute inset-0 size-full" />
}

/**
 * The felt at rest (spec §5): a warm lamp drifting over it, a light running along its gold rim, and
 * on the desktop dust in the lamp's light. Laid over the felt, the same shape; under reduced motion
 * none of it is drawn, nor where the browser cannot keep them over 25 frames a second.
 */
export function FeltAmbient({ desk, className }: { desk: boolean; className: string }) {
  // Read on every render, so turning reduced motion on mid-game takes it all away at once.
  const still = useStill()
  const slow = useSlowFrames()
  useWatchFrames(!still && !slow)
  if (still || slow) return null
  return (
    <div aria-hidden className={cx('felt-ambient pointer-events-none', className)}>
      <div className="felt-light">
        <div className="felt-lamp" />
        {desk && <Dust />}
      </div>
      <div className="felt-rimlight" />
    </div>
  )
}
