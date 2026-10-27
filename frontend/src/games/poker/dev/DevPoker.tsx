/** A development page (/dev/poker, dev builds only): the poker table drawing a server view from the
 * fixtures (backend/scripts/poker_view_fixtures.py), to look at the table and time its frames.
 *   ?s=<scenario>&v=<view index>   the view (default six_seats, its last view)
 *   ?phone=1   the phone's table    ?light=1   the light mode    ?bench=1   frame times in window.__pokerFrames */

import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { cardFaces } from '../faces'
import { paintArt } from '../render/art'
import { PokerRenderer } from '../render/Renderer'
import { SCENARIOS, type ScenarioName } from '../scene/harness'
import { PokerScene } from '../scene/PokerScene'

declare global {
  interface Window { __pokerFrames?: number[] }
}

const NAMES = ['Você', 'A Rocha', 'O Maníaco', 'Maria Eduarda Albuquerque', 'O Pescador', 'O Maníaco 2']

export function DevPoker() {
  const { t, i18n } = useTranslation()
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    const params = new URLSearchParams(window.location.search)
    const scenario = SCENARIOS[(params.get('s') ?? 'six_seats') as ScenarioName] ?? SCENARIOS.six_seats
    const view = scenario.views.at(Number(params.get('v') ?? -1)) ?? scenario.views.at(-1)!
    const phone = params.has('phone')
    let raf = 0
    let alive = true
    let renderer: PokerRenderer
    try { renderer = new PokerRenderer(cv, { art: () => paintArt(cardFaces(t)) }) } catch { return }
    const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
    const scene = new PokerScene({ renderer, phone, reduced: false, format })
    const bench = params.has('bench')
    if (bench) window.__pokerFrames = []
    const fit = () => scene.resize(window.innerWidth, window.innerHeight, Math.min(phone ? 4 : 2, window.devicePixelRatio || 1), { top: 0, right: 0, bottom: 0, left: 0 })
    void renderer.init().then(() => {
      if (!alive) return
      if (params.has('light')) renderer.setLight(true)
      fit()
      scene.snap(view, NAMES)
      window.addEventListener('resize', fit)
      let last = performance.now()
      const loop = (now: number) => {
        if (!alive) return
        if (bench) window.__pokerFrames!.push(now - last)
        scene.step(Math.min(0.05, (now - last) / 1000))
        last = now
        scene.render()
        raf = requestAnimationFrame(loop)
      }
      raf = requestAnimationFrame(loop)
    })
    return () => { alive = false; cancelAnimationFrame(raf); window.removeEventListener('resize', fit); scene.dispose() }
  }, [t, i18n.language])
  return <canvas ref={canvas} aria-label="poker table" style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', background: '#000' }} />
}
