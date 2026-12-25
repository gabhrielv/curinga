/** A development page (/dev/poker, dev builds only): the poker table playing the server's views from
 * the fixtures (backend/scripts/poker_view_fixtures.py) through the real controller, to look at the
 * table, its staging and its frames.
 *   ?s=<scenario>&v=<view index>   start at that view (default six_seats, its last view)
 *   ?play=1   tell the following views one by one (→ tells the next one)
 *   ?phone=1   the phone's table    ?light=1   the light mode    ?bench=1   frame times in window.__pokerFrames
 *   ?t=<seconds>   a frozen clock, for captures that must not move on their own: the table settles in
 *     fixed steps, the world's time is set to t, one frame is drawn in the full mode and the loop
 *     stops; window.__pokerFrozen says the frame is there
 *   a duel (s=duel…) is a run's fight on the whole table, HUD and pause, and so are its improved cards (s=plus_…): → tells the next view, and so does
 *     deciding what the fixture did; what I send goes to the console
 *   the beats of each win and ceremony in window.__pokerTrace (the review's captures wait on them) */

import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { PokerView } from '../../../net/protocol'
import { isDuel, LEAVE, rivalOf, runOf, useStory } from '../../../run/dev/fight'
import { pokerArt } from '../faces'
import { PokerTable } from '../PokerTable'
import { TableRenderer } from '../../kit/render/Renderer'
import { SCENARIOS, type ScenarioName } from '../scene/harness'
import { PokerScene } from '../scene/PokerScene'
import type { Beat } from '../../kit/scene/world'
import { Stage } from '../scene/stage'
import { TableController } from '../scene/sync'
import { makeWords } from '../words'

declare global {
  interface Window { __pokerFrames?: number[]; __pokerTrace?: Beat[]; __pokerFrozen?: boolean }
}

const BOTS = ['A Rocha', 'O Maníaco', 'Maria Eduarda Albuquerque', 'O Pescador', 'O Maníaco 2', 'O Pescador 2']

export function DevPoker() {
  const name = new URLSearchParams(window.location.search).get('s') ?? ''
  return isDuel(name) || name.startsWith('plus_') ? <DevFight name={name} /> : <DevScene />
}

function DevFight({ name }: { name: string }) {
  const scenario = SCENARIOS[name as ScenarioName] ?? SCENARIOS.duel
  const { view, onAction } = useStory<PokerView>(scenario, Number(new URLSearchParams(window.location.search).get('v') ?? 0))
  const names = view.seats.map(({ seat }) => (seat === scenario.seat ? 'Você' : seat === 0 || scenario.seat === 0 && seat === 1 ? rivalOf(name) ?? BOTS[0]! : BOTS[1]!))
  return <PokerTable view={view} names={names} onAction={onAction} run={runOf(name)} leave={view.phase === 'over' ? LEAVE : undefined} />
}

function DevScene() {
  const { t, i18n } = useTranslation()
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    const params = new URLSearchParams(window.location.search)
    const scenario = SCENARIOS[(params.get('s') ?? 'six_seats') as ScenarioName] ?? SCENARIOS.six_seats
    const frozen = params.has('t') ? Number(params.get('t')) : null
    const play = params.has('play') && frozen === null
    const start = Number(params.get('v') ?? (play ? 0 : -1))
    let next = (start < 0 ? scenario.views.length + start : start) + 1
    const phone = params.has('phone')
    let raf = 0
    let alive = true
    let renderer: TableRenderer
    try { renderer = new TableRenderer(cv, { art: () => pokerArt(t) }) } catch { return }
    const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
    const scene = new PokerScene({ renderer, phone, reduced: false, format })
    scene.world.trace = window.__pokerTrace = []
    const me = scenario.seat
    const NAMES = Array.from({ length: 6 }, (_, seat) => (seat === me ? 'Você' : BOTS[seat]!))
    const stage = new Stage(scene, makeWords(t, NAMES, me, format), format)
    const ctl = new TableController({ scene, stage, names: () => NAMES, staging: () => undefined, onBalance: () => undefined, onLive: (text) => console.info(text) })
    const tellNext = () => { const v = scenario.views[next]; if (v) { ctl.apply(v, {}); next++ } }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') tellNext() }
    let timer = 0
    const bench = params.has('bench')
    if (bench) window.__pokerFrames = []
    const fit = () => scene.resize(window.innerWidth, window.innerHeight, Math.min(phone ? 4 : 2, window.devicePixelRatio || 1), { top: 0, right: 0, bottom: 0, left: 0 })
    void renderer.init().then(() => {
      if (!alive) return
      if (frozen !== null) renderer.setLight(false)
      else if (params.has('light')) renderer.setLight(true)
      fit()
      ctl.apply(scenario.views[next - 1]!, {})
      if (frozen !== null) {
        for (let i = 0; i < 240; i++) scene.step(1 / 60)
        scene.world.time = frozen
        scene.render()
        window.__pokerFrozen = true
        return
      }
      window.addEventListener('resize', fit)
      window.addEventListener('keydown', onKey)
      if (play) timer = window.setInterval(() => { if (!ctl.busy) tellNext() }, 900)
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
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      clearInterval(timer)
      window.removeEventListener('resize', fit)
      window.removeEventListener('keydown', onKey)
      ctl.dispose()
      scene.dispose()
    }
  }, [t, i18n.language])
  return <canvas ref={canvas} aria-label="poker table" style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', background: '#000' }} />
}
