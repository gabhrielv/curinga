import { useEffect, useRef } from 'react'
import { type ChaosFace, loadFonts, paintChaos } from './render/art'

/** A chaos card as a picture among words: the face the tables deal (null: the back), painted at the size it is shown.
 * `plus`: improved by a run. */
export function ChaosPicture({ face, plus = false, readable = false, width }: { face: ChaosFace | null; plus?: boolean; readable?: boolean; width: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const tall = Math.round((width * 7) / 5)
  useEffect(() => {
    let on = true
    void loadFonts().then(() => {
      const ctx = on ? canvas.current?.getContext('2d') : null
      if (!ctx) return
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
      paintChaos(ctx, face, readable, plus)
    })
    return () => { on = false }
  }, [face, plus, readable, width])
  const sharp = Math.min(3, window.devicePixelRatio || 1)
  return <canvas ref={canvas} aria-hidden width={Math.round(width * sharp)} height={Math.round(tall * sharp)} style={{ display: 'block', width, maxWidth: '100%', aspectRatio: `${width} / ${tall}`, borderRadius: '6.5% / 4.7%' }} />
}
