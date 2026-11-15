/** A development page (/dev/blackjack, dev builds only): the 21's phone table drawing the server's
 * views from the fixtures (backend/scripts/blackjack_view_fixtures.py), each one snapped at rest, to
 * look at the table at any size and seat count.
 *   ?s=<scenario>&v=<view index>   that view (default hit_stand_win, its first view of a round in play;
 *     a negative index counts from the end)
 *   → and ← step through the scenario's views; the page's title says which one is drawn
 *   window.__bjReady says the first frame is there (the screenshots wait on it) */

import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { paintArt } from '../../kit/render/art'
import { TableRenderer } from '../../kit/render/Renderer'
import { BlackjackScene } from '../scene/BlackjackScene'
import { NAMES, SCENARIOS, type ScenarioName } from '../scene/harness'
import { cardFaces, makeWords } from '../words'

declare global {
  interface Window { __bjReady?: boolean }
}

export function DevBlackjack() {
  const { t, i18n } = useTranslation()
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    const params = new URLSearchParams(window.location.search)
    const name = (params.get('s') ?? 'hit_stand_win') as ScenarioName
    const scenario = SCENARIOS[name] ?? SCENARIOS.hit_stand_win
    const first = Math.max(0, scenario.views.findIndex((v) => v.phase === 'playing'))
    const asked = params.has('v') ? Number(params.get('v')) : first
    let at = Math.min(scenario.views.length - 1, Math.max(0, asked < 0 ? scenario.views.length + asked : asked))
    let raf = 0
    let alive = true
    let renderer: TableRenderer
    try { renderer = new TableRenderer(cv, { art: () => paintArt(cardFaces(t), { cardStyle: 'jumbo', tokens: true }) }) } catch { return }
    const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
    const scene = new BlackjackScene({ renderer, words: makeWords(t, format), reduced: false })
    const seats = NAMES.slice(0, scenario.views[0]!.seats.length)
    const draw = () => {
      scene.snap(scenario.views[at]!, scenario.seat, seats)
      document.title = `${name} · ${at + 1}/${scenario.views.length} · ${scenario.views[at]!.phase}`
    }
    const fit = () => scene.resize(window.innerWidth, window.innerHeight, Math.min(3, window.devicePixelRatio || 1))
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
      at = Math.min(scenario.views.length - 1, Math.max(0, at + (e.key === 'ArrowRight' ? 1 : -1)))
      draw()
    }
    void renderer.init().then(async () => {
      if (!alive) return
      try { await document.fonts.load('400 60px Limelight') } catch { /* the stack falls back */ }
      if (!alive) return
      renderer.setLight(false)
      fit()
      draw()
      window.addEventListener('resize', fit)
      window.addEventListener('keydown', onKey)
      let last = performance.now()
      const loop = (now: number) => {
        if (!alive) return
        scene.frame(Math.min(0.05, (now - last) / 1000))
        last = now
        window.__bjReady = true
        raf = requestAnimationFrame(loop)
      }
      raf = requestAnimationFrame(loop)
    })
    return () => {
      alive = false
      window.__bjReady = false
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', fit)
      window.removeEventListener('keydown', onKey)
      scene.dispose()
    }
  }, [t, i18n.language])
  return <canvas ref={canvas} aria-label={t('blackjack.table.aria')} style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', background: '#000' }} />
}
