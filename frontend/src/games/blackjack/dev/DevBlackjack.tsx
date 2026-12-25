/** A development page (/dev/blackjack, dev builds only): the 21's phone table playing the server's
 * views from the fixtures (backend/scripts/blackjack_view_fixtures.py) as the room will, with sound:
 * the first view is placed at rest, each next one is staged by the table's controller.
 *   ?s=<scenario>&v=<view index>   start at that view (default hit_stand_win at its first view of a round
 *     in play; a negative index counts from the end)
 *   &play=1        play the scenario on its own, a view every 0.7 s once the table is idle
 *   &reduced=1     reduced motion
 *   &frame=633     the owner's own browser: the table in a 390 x 633 frame
 *   &hud=0         without the dev lines on top (the cartouche, the pill, the balance)
 *   → stages the next view, ← places the previous one at rest, space plays or stops, P pauses, a tap
 *   skips what plays; the page's title says which view is on the table
 *   &table=1       the room's engine table itself (its HUD, the bar, my cards, the reading panel) on the view, its
 *     deadlines 20 s from each view, the intents it sends in the console; → stages the next view
 *   &table=1&dom=1 the desktop's DOM table (and a phone's without WebGL 2) on the same views
 *   a duel (s=duel…) is a run's fight, with its pause: what I decide there stages the next view when it is what
 *     the fixture did, and leaving is told in the console
 *   window.__bjReady says the first frame is there; window.__bjPlay(i) stages the views up to i, one after
 *   the other; window.__bjIdle() says nothing plays; window.__bjBeats() lists the moments staged so far,
 *   the steps of my ladder and of the match's end among them (the screenshots wait on them) */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { unlockAudio } from '../../../audio/sfx'
import type { ActionPayload } from '../../../net/protocol'
import { paintArt } from '../../kit/render/art'
import { TableRenderer } from '../../kit/render/Renderer'
import { useRewardStore } from '../../../rewards/store'
import { isDuel, LEAVE, runOf, stepOf } from '../../../run/dev/fight'
import { BlackjackEngineTable } from '../BlackjackEngineTable'
import { BlackjackTable } from '../BlackjackTable'
import { BlackjackScene } from '../scene/BlackjackScene'
import { NAMES, type Scenario, SCENARIOS } from '../scene/harness'
import { type CartoucheState, TableController } from '../scene/sync'
import { cardFaces, makeWords } from '../words'

/** A scenario by the name in the address (the default when there is none of that name). */
const scenarioOf = (name: string): Scenario => (SCENARIOS as Record<string, Scenario>)[name] ?? SCENARIOS.hit_stand_win

declare global {
  interface Window { __bjReady?: boolean; __bjPlay?: (to: number) => Promise<void>; __bjIdle?: () => boolean; __bjBeats?: () => string[] }
}

interface DevHud { cartouche: CartoucheState | null; pill: string | null; balance: string; gain: string; live: string }

const RUN = { view: story('elite')[0]!, onLeave: () => console.info('leave') }
const LEAVE = { label: 'Ver a conta', onLeave: RUN.onLeave }
/** An intent as the fixtures write their steps: "0:ask_card:debt". */
const stepOf = (seat: number, { kind, ...more }: ActionPayload) => [seat, kind, ...Object.values(more)].join(':')

/** The room's engine table on a fixture's views, stepped with → (or __bjPlay). */
function DevTable() {
  const params = new URLSearchParams(window.location.search)
  const name = params.get('s') ?? 'hit_stand_win'
  const dom = params.get('dom') === '1'
  const scenario = scenarioOf(name)
  const views = scenario.views
  const asked = params.has('v') ? Number(params.get('v')) : Math.max(0, views.findIndex((v) => v.phase === 'playing'))
  const [at, setAt] = useState(Math.min(views.length - 1, Math.max(0, asked < 0 ? views.length + asked : asked)))
  const view = views[at]!
  const names = useMemo(() => NAMES.slice(0, view.seats.length).map((n) => n.name), [view.seats.length])
  // a dev page's clock: each view's decisions time out 20 s after it
  const [until, setUntil] = useState(() => Date.now() + 20_000)
  const deadlines = useMemo(() => (scenario.seat === null ? {} : { [String(scenario.seat)]: until }), [until, scenario.seat])
  const step = (to: number) => { setAt(to); setUntil(Date.now() + 20_000) }
  const atRef = useRef(at)
  const stepRef = useRef(step)
  useEffect(() => {
    atRef.current = at
    stepRef.current = step
    document.title = `${name} · ${at + 1}/${views.length} · ${views[at]!.phase}`
  })
  useEffect(() => {
    const ready = setInterval(() => { window.__bjReady = dom ? document.querySelector('[data-reward="stage"]') !== null : document.querySelector('.bj-table') !== null && document.querySelector('.bj-veil') === null }, 100)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') stepRef.current(Math.min(views.length - 1, atRef.current + 1)) }
    window.addEventListener('keydown', onKey)
    window.__bjIdle = () => !useRewardStore.getState().busy
    window.__bjPlay = async (to: number) => {
      while (atRef.current < Math.min(to, views.length - 1)) {
        while (useRewardStore.getState().busy) await new Promise((r) => setTimeout(r, 30))
        const next = atRef.current + 1
        stepRef.current(next)
        while (atRef.current < next) await new Promise((r) => setTimeout(r, 30))
        await new Promise((r) => setTimeout(r, 60))
      }
    }
    return () => { clearInterval(ready); window.removeEventListener('keydown', onKey) }
  }, [views.length, dom])
  const onAction = (action: ActionPayload) => {
    console.info('intent', action)
    if (fight && scenario.steps[at + 1] === stepOf(scenario.seat ?? 0, action)) step(at + 1)
  }
  const fight = isDuel(name)
  const table = { view, names, onAction, ...(fight ? { run: runOf(name), leave: view.phase === 'over' ? LEAVE : undefined } : { deadlines }) }
  if (dom) return <div className="mx-auto max-w-5xl p-4"><BlackjackTable {...table} rewards /></div>
  return <BlackjackEngineTable {...table} chaos={name !== 'events_off'} />
}

export function DevBlackjack() {
  if (new URLSearchParams(window.location.search).get('table') === '1') return <DevTable />
  return <DevScene />
}

function DevScene() {
  const { t, i18n } = useTranslation()
  const canvas = useRef<HTMLCanvasElement>(null)
  const [hud, setHud] = useState<DevHud>({ cartouche: null, pill: null, balance: '', gain: '', live: '' })
  const query = new URLSearchParams(window.location.search)
  const frame = query.get('frame') === '633'
  const showHud = query.get('hud') !== '0'
  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    const params = new URLSearchParams(window.location.search)
    const name = params.get('s') ?? 'hit_stand_win'
    const scenario = scenarioOf(name)
    const views = scenario.views
    const first = Math.max(0, views.findIndex((v) => v.phase === 'playing'))
    const asked = params.has('v') ? Number(params.get('v')) : first
    let at = Math.min(views.length - 1, Math.max(0, asked < 0 ? views.length + asked : asked))
    let raf = 0
    let alive = true
    let auto: ReturnType<typeof setInterval> | null = null
    let paused = false
    let renderer: TableRenderer
    try { renderer = new TableRenderer(cv, { art: () => paintArt(cardFaces(t), { cardStyle: 'jumbo', tokens: true, cols: 12, jokers: true }) }) } catch { return }
    const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
    const seats = NAMES.slice(0, views[0]!.seats.length)
    const words = makeWords(t, format, (seat) => seats[seat]?.name ?? `#${seat + 1}`)
    const scene = new BlackjackScene({ renderer, words, reduced: params.get('reduced') === '1' })
    const title = () => { document.title = `${name} · ${at + 1}/${views.length} · ${views[at]!.phase}` }
    // every moment staged (the ladder's steps among them), for the screenshots to wait on
    const beats: { step: string }[] = []
    const controller = () => { const c = new TableController({
      scene, seat: scenario.seat, seats: () => seats,
      staging: () => {},
      onBalance: (from, to) => setHud((h) => ({ ...h, balance: `${format(from)} → ${format(to)}` })),
      onGain: (v) => setHud((h) => ({ ...h, gain: v > 0 ? `+${format(v)}` : `−${format(-v)}` })),
      onLive: (text) => setHud((h) => ({ ...h, live: text })),
      onCartouche: (c) => setHud((h) => ({ ...h, cartouche: c })),
      onPill: (text) => setHud((h) => ({ ...h, pill: text })),
    }); c.stage.ladderLog = beats; return c }
    let ctl = controller()
    const stageNext = () => {
      if (at >= views.length - 1) return false
      at++
      ctl.apply(views[at]!, {})
      title()
      return true
    }
    const placeAt = (i: number) => {
      at = Math.min(views.length - 1, Math.max(0, i))
      ctl.dispose()
      ctl = controller()
      ctl.apply(views[at]!, {})
      title()
    }
    const fit = () => {
      const r = cv.getBoundingClientRect()
      scene.resize(r.width, r.height, Math.min(3, window.devicePixelRatio || 1))
    }
    const toggleAuto = () => {
      if (auto) { clearInterval(auto); auto = null; return }
      auto = setInterval(() => { if (!ctl.busy && !stageNext() && auto) { clearInterval(auto); auto = null } }, 700)
    }
    const onKey = (e: KeyboardEvent) => {
      unlockAudio()
      if (e.key === 'ArrowRight') stageNext()
      else if (e.key === 'ArrowLeft') placeAt(at - 1)
      else if (e.key === ' ') { e.preventDefault(); toggleAuto() }
      else if (e.key === 'p' || e.key === 'P') { paused = !paused; ctl.setPaused(paused ? Date.now() : null) }
    }
    const onTap = () => { unlockAudio(); ctl.skip() }
    window.__bjPlay = async (to: number) => {
      while (alive && at < Math.min(to, views.length - 1)) {
        while (alive && ctl.busy) await new Promise((r) => setTimeout(r, 30))
        stageNext()
        await new Promise((r) => setTimeout(r, 0))
      }
    }
    window.__bjIdle = () => !ctl.busy
    scene.world.trace = beats
    window.__bjBeats = () => beats.map((b) => b.step)
    void renderer.init().then(async () => {
      if (!alive) return
      try { await document.fonts.load('400 60px Limelight') } catch { /* the stack falls back */ }
      if (!alive) return
      renderer.setLight(false)
      fit()
      ctl.apply(views[at]!, {})
      title()
      window.addEventListener('resize', fit)
      window.addEventListener('keydown', onKey)
      cv.addEventListener('pointerdown', onTap)
      if (params.get('play') === '1') toggleAuto()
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
      if (auto) clearInterval(auto)
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', fit)
      window.removeEventListener('keydown', onKey)
      cv.removeEventListener('pointerdown', onTap)
      ctl.dispose()
      scene.dispose()
    }
  }, [t, i18n.language])
  const c = hud.cartouche
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000', display: 'grid', placeItems: frame ? 'center' : 'stretch' }}>
      <canvas ref={canvas} aria-label={t('blackjack.table.aria')} style={frame ? { width: 390, height: 633 } : { width: '100vw', height: '100vh' }} />
      {showHud && (
        <div aria-live="polite" style={{ position: 'fixed', left: 10, top: 8, right: 112, font: '11px/1.35 ui-monospace, monospace', color: '#9fffe6', background: 'rgba(6, 18, 16, 0.72)', padding: '4px 8px', borderRadius: 6, pointerEvents: 'none' }}>
          <div>{c ? `${c.name} · ${c.message ?? c.desc}` : ''}</div>
          <div style={{ color: '#d6c08a' }}>{[hud.pill, hud.balance, hud.gain].filter(Boolean).join(' · ')}</div>
          <div style={{ color: '#8a9a96' }}>{hud.live}</div>
        </div>
      )}
    </div>
  )
}
