import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePrefersReducedMotion } from '../../design/motion'
import { PHONE } from '../../design/phone'
import { useMedia } from '../../design/useMedia'
import type { ErrorInfo } from '../../net/errors'
import type { ActionPayload, HandRank, PokerView } from '../../net/protocol'
import { cardName } from '../../design/cards'
import { useRewardStore } from '../../rewards/store'
import { type FightRun, useHouse } from '../../run/pause/useHouse'
import { sound } from '../kit/audio'
import { baseId } from '../kit/cardId'
import { named } from '../kit/cardWords'
import { pokerArt, waitsForBoard } from './faces'
import { ActionPlates } from './hud/ActionPlates'
import { ChaosCardSheet } from './hud/ChaosCardSheet'
import { type Choice, type Option, optionsOf } from './hud/choice'
import { ChoicePanel } from './hud/ChoicePanel'
import { Cartouche, MeLine, TurnPill } from './hud/Hud'
import { type KeyTarget, KeyTargets } from './hud/KeyTargets'
import './hud/poker.css'
import { useHouseCards } from './houseCards'
import { SrTable } from './hud/SrTable'
import { attachGestures, type GestureWords } from './scene/gestures'
import { TableRenderer } from '../kit/render/Renderer'
import { type Insets, PokerScene } from './scene/PokerScene'
import { Stage, type Words } from './scene/stage'
import { TableController } from './scene/sync'
import { makeWords } from './words'

/** The actions a Mordaça goes with. */
const GAG_KINDS = new Set(['call', 'raise', 'all_in'])
/** An action with my armed Mordaça (its chaos-hand index), when it is one the Mordaça goes with. */
const withGag = (action: ActionPayload, gag: number | null): ActionPayload =>
  gag !== null && GAG_KINDS.has(action.kind) ? { ...action, gag } : action
const isGag = (id: string) => baseId(id) === 'poker.gag'

export interface PokerTableProps {
  view: PokerView
  names: string[]
  /** seat -> epoch ms when that seat's decision times out (the server decides). */
  deadlines?: Record<string, number>
  /** Omitted: the table only watches (the match is over, or I am not seated). */
  onAction?: (action: ActionPayload) => void
  /** The pause button, set in the table's corner. */
  toolbar?: ReactNode
  /** A veil over the table (the pause). */
  veil?: ReactNode
  /** When the match was paused (epoch ms), or null: the table and its hourglass stand still. */
  pausedAt?: number | null
  /** The server's last refusal, said on the table. */
  refused?: ErrorInfo | null
  /** The connection dropped and is coming back. */
  reconnecting?: boolean
  /** Whether this match deals chaos cards (the room's setting: the view does not say). */
  chaos?: boolean
  /** After the end: a rematch (for the host) and back to the room. */
  onRematch?: () => void
  onLobby?: () => void
  /** The run this fight belongs to: its pause takes the place of the room's, and nobody's decision is timed. */
  run?: FightRun
  /** After the end of a run's fight: back to its account. */
  leave?: { label: string; onLeave: () => void }
}

const NO_CARDS: string[] = []

/**
 * The poker table (spec F2 §7): one WebGL canvas with a lamp over real felt, cards and clay chips,
 * from the approved mockup "poker-motor" ("O poço de luz"), with brass and lacquer plates over it.
 * The scene stages each server view; the HUD follows the view the scene shows, not the newest one,
 * so the balance, the pot and my hand's name never run ahead of the table. Without WebGL 2 a veil
 * says so: there is no flat table (spec §12).
 */
export function PokerTable(props: PokerTableProps) {
  const { view, names, deadlines = {}, onAction, toolbar, veil, refused = null, reconnecting = false, chaos = true, onRematch, onLobby, run, leave } = props
  const { t, i18n } = useTranslation()
  const phone = useMedia(PHONE)
  const reduced = usePrefersReducedMotion()
  const root = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const cartouche = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const corner = useRef<HTMLDivElement>(null)
  const live = useRef<HTMLParagraphElement>(null)
  const ctlRef = useRef<TableController | null>(null)
  /** The engine: starting (its art bakes), ready with its scene, or no WebGL 2 at all. */
  const [engine, setEngine] = useState<{ state: 'loading' } | { state: 'ready'; scene: PokerScene } | { state: 'failed' }>({ state: 'loading' })
  const ready = engine.state === 'ready'
  const noGL = engine.state === 'failed'
  const sceneRef = useRef<PokerScene | null>(null)
  const [told, setTold] = useState<PokerView | null>(null)
  const [decision, setDecision] = useState(false)
  const [streak, setStreak] = useState(0)
  const [result, setResult] = useState<HandRank | null>(null)
  const [netPaid, setNetPaid] = useState<number | null>(null)
  const [roll, setRoll] = useState<number | null>(null)
  const [gain, setGain] = useState<{ text: string; key: number } | null>(null)
  const [sheet, setSheet] = useState<{ index: number; moment: string } | null>(null)
  const [picking, setPicking] = useState<(Choice & { moment: string }) | null>(null)
  /** The decision moment my Mordaça was armed in (a tap on it): it goes with my next call or raise there. */
  const [armedAt, setArmedAt] = useState<string | null>(null)
  /** The view I acted on: until the table answers with another, or refuses what I sent, my plates and my
   * cards wait (a second tap would reach the server as stale and come back as an alert). */
  const [sentOn, setSentOn] = useState<PokerView | null>(null)
  const [refusalSeen, setRefusalSeen] = useState(refused)
  if (refused !== refusalSeen) { setRefusalSeen(refused); if (refused) setSentOn(null) }
  const [wasReconnecting, setWasReconnecting] = useState(reconnecting)
  if (reconnecting !== wasReconnecting) { setWasReconnecting(reconnecting); if (!reconnecting) setSentOn(null) }
  const sent = sentOn === view
  const [fire, setFire] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [dragLabel, setDragLabel] = useState<{ text: string; x: number; y: number } | null>(null)
  const [, setLayout] = useState(0)

  const me = view.you?.seat ?? null
  const display = names.map((n, seat) => (seat === me ? t('poker.table.hud.you') : n))
  const name = (seat: number) => display[seat] ?? `#${seat + 1}`
  const cardLabel = (id: string) => named(t(`events.${baseId(id)}.name`), id)
  const format = useCallback((n: number) => new Intl.NumberFormat(i18n.language).format(n), [i18n.language])
  // what the engine reads lives in refs: it is made once and reads the latest words, names and locale
  const formatRef = useRef(format)
  const namesRef = useRef(display)
  const wordsRef = useRef<Words>(makeWords(t, display, me, format))
  const tRef = useRef(t)
  const sendRef = useRef(onAction)
  /** My armed Mordaça's index, for what the gestures send. */
  const gagRef = useRef<number | null>(null)
  const viewRef = useRef(view)
  /** Whether a gesture on the table may act now: my decision, nothing paused, no panel open. */
  const enabledRef = useRef(false)
  const gestureWords = (): GestureWords => ({
    drag: t('poker.table.gestures.drag'),
    raiseTo: (amount) => t('poker.raise', { amount }),
    bet: (amount) => t('poker.table.hud.bet', { amount }),
    dropToFold: t('poker.table.gestures.dropToFold'),
    checkIsFree: t('poker.table.gestures.checkIsFree'),
    payFirst: (amount) => t('poker.table.gestures.payFirst', { amount }),
  })
  const gestureWordsRef = useRef<GestureWords>(gestureWords())
  useLayoutEffect(() => {
    formatRef.current = format
    namesRef.current = display
    wordsRef.current = makeWords(t, display, me, format)
    tRef.current = t
    sendRef.current = onAction
    viewRef.current = view
    gestureWordsRef.current = gestureWords()
  })
  // a word for a moment under the cartouche, and for the screen readers
  const noteTimer = useRef(0)
  const say = useCallback((text: string) => {
    setNote(text)
    if (live.current) live.current.textContent = text
    window.clearTimeout(noteTimer.current)
    noteTimer.current = window.setTimeout(() => setNote(null), 2600)
  }, [])
  useEffect(() => () => window.clearTimeout(noteTimer.current), [])

  // my balance counts up when a pot comes to me, with the coins' ticks; what it counted stays until the
  // table tells its view (the staging goes on past the count), and a view told during the count takes over
  // once the count ends
  const rollRef = useRef({ raf: 0, counting: false, told: false })
  const rollBalance = useCallback((from: number, to: number, ms: number) => {
    const r = rollRef.current
    cancelAnimationFrame(r.raf)
    r.told = false
    if (reduced || ms <= 0 || typeof requestAnimationFrame !== 'function') { r.counting = false; setRoll(to); return }
    r.counting = true
    const t0 = performance.now()
    let lastTick = 0, n = 0
    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / ms), e = 1 - (1 - u) * (1 - u)
      setRoll(Math.round(from + (to - from) * e))
      if (now - lastTick > 60) { lastTick = now; sound('coin', n++) }
      if (u < 1) r.raf = requestAnimationFrame(step)
      else { r.counting = false; setRoll(r.told ? null : to) }
    }
    r.raf = requestAnimationFrame(step)
  }, [reduced])
  /** The table told a view: my balance reads it, now or once the count ends. */
  const rollTold = useCallback(() => {
    const r = rollRef.current
    if (r.counting) r.told = true
    else setRoll(null)
  }, [])
  useEffect(() => () => cancelAnimationFrame(rollRef.current.raf), [])

  /** The HUD's insets for the camera's fit, measured from the HUD itself. */
  const fit = useCallback(() => {
    const scene = sceneRef.current, st = stage.current
    if (!scene || !st) return
    const r = st.getBoundingClientRect()
    const w = r.width || window.innerWidth, h = r.height || window.innerHeight
    const top = cartouche.current ? Math.max(0, cartouche.current.getBoundingClientRect().bottom - r.top + 8) : 0
    const plates = bar.current?.getBoundingClientRect()
    const bottom = plates && plates.height ? Math.max(0, r.bottom - plates.top + 8) : 0
    const hud: Insets = phone ? { top, right: 2, bottom, left: 2 } : { top, right: 24, bottom, left: 24 }
    scene.resize(w, h, Math.min(phone ? 3 : 2, window.devicePixelRatio || 1), hud)
    setLayout((k) => k + 1)
  }, [phone])

  // the engine lives as long as the table (made again for the phone's table or a change of motion)
  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    let alive = true
    let raf = 0
    const fail = () => {
      if (!alive) return
      useRewardStore.getState().setBusy(false) // no scene of the end to wait for
      setEngine({ state: 'failed' })
    }
    let renderer: TableRenderer
    try {
      renderer = new TableRenderer(cv, { art: () => pokerArt(tRef.current, run !== undefined) })
    } catch {
      // no WebGL 2 at all: said once the effect has run, as a failed start
      void Promise.resolve().then(fail)
      return () => { alive = false }
    }
    const scene = new PokerScene({ renderer, phone, reduced, clock: run === undefined, format: (n) => formatRef.current(n) })
    const words = new Proxy({} as Words, { get: (_, key) => (wordsRef.current as unknown as Record<string | symbol, unknown>)[key] })
    const st = new Stage(scene, words, (n) => formatRef.current(n))
    const refresh = () => { const c = ctlRef.current; if (c) { setDecision(c.myDecision); setStreak(c.streak) } }
    const ctl = new TableController({
      scene, stage: st, names: () => namesRef.current,
      staging: (busy) => { useRewardStore.getState().setBusy(busy); refresh() },
      onBalance: (from, to, ms, kind) => {
        rollBalance(from, to, ms)
        if (kind === 'win' && phone && to > from) setGain({ text: `+${formatRef.current(to - from)}`, key: Date.now() })
      },
      onLive: (text) => { if (live.current) live.current.textContent = text },
      told: (v) => { setTold(v); rollTold(); refresh() },
      onResult: setResult,
      onRefund: setNetPaid,
    })
    sceneRef.current = scene
    ctlRef.current = ctl
    const detachGestures = attachGestures({
      stage: stage.current!, canvas: cv, balance: () => root.current?.querySelector<HTMLElement>('.pk-bal') ?? null, scene,
      view: () => viewRef.current, enabled: () => enabledRef.current, send: (a) => { setArmedAt(null); setSentOn(viewRef.current); sendRef.current?.(withGag(a, gagRef.current)) },
      words: new Proxy({} as GestureWords, { get: (_, key) => (gestureWordsRef.current as unknown as Record<string | symbol, unknown>)[key] }),
      label: (text, x = 0, y = 0) => setDragLabel(text === null ? null : { text, x, y }),
      toast: say, format: (n) => formatRef.current(n),
    })
    const onResize = () => fit()
    void renderer.init().then(() => {
      if (!alive) return
      fit()
      setEngine({ state: 'ready', scene })
      let last = performance.now(), slow = 0, avg = 1 / 60, frame = 0
      const loop = (now: number) => {
        if (!alive) return
        const dt = Math.min(0.05, (now - last) / 1000)
        last = now
        // a slow device keeps its resolution and drops effects for the rest of the match
        avg = avg * 0.95 + dt * 0.05
        if (!renderer.light && avg > 1 / 22) { if (++slow > 180) renderer.setLight(true) } else slow = 0
        scene.step(dt)
        // the light mode draws at most 30 frames a second
        if (!renderer.light || frame++ % 2 === 0) scene.render()
        raf = requestAnimationFrame(loop)
      }
      if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(loop)
    }).catch(fail)
    window.addEventListener('resize', onResize)
    return () => {
      alive = false
      if (raf) cancelAnimationFrame(raf)
      detachGestures()
      window.removeEventListener('resize', onResize)
      ctl.dispose()
      scene.dispose()
      renderer.dispose()
      sceneRef.current = null
      ctlRef.current = null
      setEngine({ state: 'loading' })
    }
    // made once per phone/motion setting; the views reach it through the effects below
  }, [phone, reduced]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (ready) ctlRef.current?.apply(view, deadlines) }, [view, deadlines, ready])
  // the match ends while this table watches: the victory screen waits for the ceremony on the table
  // (before the browser paints, so it never flashes over the table)
  const phaseSeen = useRef(view.phase)
  useLayoutEffect(() => {
    if (view.phase === 'over' && phaseSeen.current !== 'over' && ready && !noGL) useRewardStore.getState().setBusy(true)
    phaseSeen.current = view.phase
  }, [view.phase, ready, noGL])
  useEffect(() => () => useRewardStore.getState().setBusy(false), [])
  // the corner's width leaves room on the phone's cartouche
  useEffect(() => {
    const c = corner.current
    if (!c || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => root.current?.style.setProperty('--corner-w', `${c.offsetWidth}px`))
    ro.observe(c)
    return () => ro.disconnect()
  }, [])

  useEffect(() => { if (!gain) return; const id = window.setTimeout(() => setGain(null), 2100); return () => window.clearTimeout(id) }, [gain])

  // a card played lights the cartouche up
  const activeCount = told?.events.active.length ?? 0
  const seenActive = useRef(activeCount)
  useEffect(() => {
    if (activeCount > seenActive.current && !reduced) { setFire(true); const id = window.setTimeout(() => setFire(false), 1100); seenActive.current = activeCount; return () => window.clearTimeout(id) }
    seenActive.current = activeCount
  }, [activeCount, reduced])
  // the server's refusals and a dropped connection, said under the cartouche
  const firstRefusal = useRef(refused)
  useEffect(() => {
    if (!refused || refused === firstRefusal.current) return
    setNote(t(`errors.${refused.code}`, { defaultValue: refused.message }))
    const id = window.setTimeout(() => setNote(null), 3200)
    return () => window.clearTimeout(id)
  }, [refused]) // eslint-disable-line react-hooks/exhaustive-deps

  // a choice or a card sheet belongs to the moment it opened in: a new action anywhere closes it
  const moment = `${view.hand}:${view.history.length}:${view.phase}`
  const you = view.you
  const mySeat = me === null ? undefined : view.seats[me]
  const myDeadline = me === null ? undefined : deadlines[String(me)]
  // the two cards my Três cartas+ showed me: the table waits for the one I keep, with nothing to tap first
  const keep: Choice | null = decision && !sent && onAction !== undefined && you?.pick.length ? { kind: 'pick', cards: you.pick } : null
  const choice: Choice | null = keep ?? (picking && picking.moment === moment && decision ? picking : null)
  const openSheet = sheet && sheet.moment === moment && decision ? sheet.index : null
  const house = useHouse({
    game: 'poker', told: told?.you?.house, newest: you?.house, run, cards: useHouseCards(), hand: you?.chaos_hand ?? NO_CARDS, onAction, refused,
    reading: openSheet !== null || choice !== null, ended: (told ?? view).phase === 'over',
  })
  const pausedAt = props.pausedAt ?? house.pausedAt
  const paused = pausedAt !== null
  useEffect(() => { if (ready) ctlRef.current?.setPaused(pausedAt) }, [pausedAt, ready])
  // A Cartomante looks at a card of mine: said once a hand, as her loupe lands on it
  const peek = me === null || !told?.you || told.you.peeked == null ? null
    : t('poker.table.hud.peeked', { name: name(told.seats.find((s) => s.seat !== me)?.seat ?? me), card: cardName(t, told.you.hole[told.you.peeked] ?? '') })
  const peekOf = peek === null ? null : `${told!.hand}: ${peek}`
  const [peekRead, setPeekRead] = useState<string | null>(null)
  useEffect(() => {
    if (peekOf === null) return
    const id = window.setTimeout(() => setPeekRead(peekOf), 2600)
    return () => window.clearTimeout(id)
  }, [peekOf])
  // my Mordaça may be armed on my decision, with nothing else open; armed, it lasts the decision's moment
  const canArm = decision && !sent && !paused && onAction !== undefined && you !== null && you.gag !== null && openSheet === null && choice === null
  const gag = canArm && armedAt === moment ? you!.gag : null
  // the choice's options light in mint on the table itself (the Coringa's board cards, the cards of
  // the seats an Espiã may target, my own for the Troca, the two to keep one of); armed, my Mordaça lights on the felt
  const glowKeys = (!choice ? (gag !== null ? [`h${gag}`] : []) : choice.kind === 'spy'
    ? choice.seats.flatMap((seat) => Array.from({ length: view.seats[seat]?.cards ?? 0 }, (_, i) => `s${seat}:${i}`))
    : choice.kind === 'swap'
      ? choice.cards.map((c) => you?.hole.indexOf(c) ?? -1).filter((i) => i >= 0).map((i) => `s${me}:${i}`)
      : choice.kind === 'pick' ? choice.cards.map((_, k) => `ray${k}`)
      : optionsOf(t, choice, name).options.map((o) => view.board.indexOf(o.key)).filter((k) => k >= 0).map((k) => `b${k}`)).join(' ')
  useEffect(() => { if (ready) ctlRef.current?.glow(glowKeys ? glowKeys.split(' ') : []) }, [glowKeys, ready])
  const enabled = decision && !sent && !paused && openSheet === null && choice === null && onAction !== undefined
  useLayoutEffect(() => { enabledRef.current = enabled; gagRef.current = gag })
  const send = (action: ActionPayload) => { setPicking(null); setSheet(null); setArmedAt(null); setSentOn(view); sendRef.current?.(withGag(action, gag)) }
  const pick = ({ does }: Option) => { if ('send' in does) send(does.send); else setPicking({ ...does.ask, moment }) }
  const playable = (index: number) => decision && !sent && !paused && onAction !== undefined && you !== null && you.legal.includes('play_card') && you.playable_cards.includes(index)
  // my Coringa before the flop: in my hand, dim, and a tap says it waits for the board
  const waits = (index: number) => you !== null && waitsForBoard(you.chaos_hand[index] ?? '', view.board.length)
  const playCard = (index: number) => {
    setSheet(null)
    const needs = you?.needs[index] ?? {}
    if (needs.card?.length) setPicking({ kind: 'wild', index, cards: needs.card, more: needs.card2, moment })
    else if (needs.target?.length) setPicking({ kind: 'spy', index, seats: needs.target, moment })
    else if (needs.hole?.length) setPicking({ kind: 'swap', index, cards: needs.hole, moment })
    else send({ kind: 'play_card', index })
  }
  // a tap on one of my chaos cards (in the bar or on the felt): the Mordaça arms or disarms (it goes
  // with my bet, not on its own), a Coringa before the flop says it waits, any other asks to play it
  const tapCard = (index: number) => {
    const card = you?.chaos_hand[index] ?? ''
    if (isGag(card)) {
      if (!canArm) { say(t('poker.chaos.gagWhen')); return }
      const on = gag === null
      setArmedAt(on ? moment : null)
      if (live.current) live.current.textContent = t(on ? 'poker.chaos.gagArmed' : 'poker.chaos.gagKept')
    } else if (waits(index)) say(t('poker.chaos.wildNeedsBoard'))
    else setSheet({ index, moment })
  }

  // what can be tapped on the canvas now, where the scene drew it
  const targets: KeyTarget[] = []
  const scene = engine.state === 'ready' ? engine.scene : null
  if (scene && me !== null) {
    // my hand: where my cards lie (held, they lift; thrown up, a fold), the touch passing through to the canvas
    const rect = scene.screenRect({ kind: 'seat', seat: me })
    if (rect) targets.push({ id: 'hand', rect, label: t('poker.table.hud.myHand'), does: { kind: 'passive' } })
  }
  if (scene) {
    if (choice) {
      const { options } = optionsOf(t, choice, name)
      for (const [i, o] of options.entries()) {
        const hole = you?.hole.indexOf(o.key) ?? -1, board = view.board.indexOf(o.key)
        const [id, target] = choice.kind === 'spy' ? [`seat-${choice.seats[i]}`, { kind: 'seat', seat: choice.seats[i]! }] as const
          : choice.kind === 'pick' ? [`ray-${i}`, { kind: 'ray', k: i }] as const
            : choice.kind === 'swap' ? [`hole-${hole}`, { kind: 'hole', i: hole }] as const : [`board-${board}`, { kind: 'board', k: board }] as const
        const rect = scene.screenRect(target)
        if (rect) targets.push({ id, rect, label: o.label, does: { kind: 'option', option: o } })
      }
    } else if (decision && you) {
      for (let j = 0; j < you.chaos_hand.length; j++) {
        const rect = scene.screenRect({ kind: 'chaos', j })
        const card = you.chaos_hand[j]!
        const label = cardLabel(card)
        if (!rect) continue
        if (isGag(card)) targets.push({ id: `chaos-${j}`, rect, label, does: canArm ? { kind: 'card', index: j } : { kind: 'say', text: t('poker.chaos.gagWhen') } })
        else if (playable(j)) targets.push({ id: `chaos-${j}`, rect, label, does: { kind: 'card', index: j } })
        else if (waits(j)) targets.push({ id: `chaos-${j}`, rect, label, does: { kind: 'say', text: t('poker.chaos.wildNeedsBoard') } })
      }
    }
  }

  const hud = told ?? view
  const hudMe = me === null ? undefined : hud.seats[me]
  const myChaos = you && you.chaos_hand.length > 0 && !mySeat?.eliminated ? (
    <div className="pk-my-chaos" role="group" aria-label={t('poker.table.hud.myChaos')}>
      {you.chaos_hand.map((card, i) => isGag(card) ? (
        // my Mordaça: a tap arms it for my next call or raise (pressed), another keeps it
        <button key={`${card}-${i}`} type="button" className={`pk-btn chaos${gag !== null ? ' armed' : ''}${canArm ? '' : ' waiting'}`}
          aria-pressed={gag !== null} aria-disabled={canArm ? undefined : 'true'} title={canArm ? undefined : t('poker.chaos.gagWhen')}
          disabled={openSheet !== null || choice !== null} onClick={() => tapCard(i)}>
          {cardLabel(card)}
        </button>
      ) : waits(i) ? (
        <button key={`${card}-${i}`} type="button" className="pk-btn chaos waiting" aria-disabled="true"
          title={t('poker.chaos.wildNeedsBoard')} onClick={() => say(t('poker.chaos.wildNeedsBoard'))}>
          {cardLabel(card)}
        </button>
      ) : (
        <button key={`${card}-${i}`} type="button" className="pk-btn chaos" disabled={!playable(i) || openSheet !== null || choice !== null}
          onClick={() => setSheet({ index: i, moment })}>
          {cardLabel(card)}
        </button>
      ))}
    </div>
  ) : null

  return (
    <div ref={root} className="poker-table" data-phone={phone ? '' : undefined} role="region" aria-label={t('poker.table.hud.region')}>
      {/* a tap on the felt while the decision is not mine finishes the staging at once (not a tap on the HUD) */}
      <div ref={stage} className="pk-stage" onPointerDown={(e) => { if (!decision && e.target === canvas.current) ctlRef.current?.skip() }}>
        <canvas ref={canvas} aria-hidden />
        <div inert={paused || openSheet !== null}>
          <KeyTargets targets={targets} onTap={(k) => { if (k.does.kind === 'option') pick(k.does.option); else if (k.does.kind === 'card') tapCard(k.does.index); else if (k.does.kind === 'say') say(k.does.text) }} />
          <Cartouche ref={cartouche} view={told} names={display} chaos={chaos} fire={fire} note={reconnecting ? t('room.reconnecting') : note ?? (peekOf === peekRead ? null : peek)} format={format} />
          <div ref={corner} className="pk-corner">
            <span className="pk-hand-of">{hud.hand_limit ? t('poker.handOf', { hand: hud.hand, total: hud.hand_limit }) : t('poker.hand', { hand: hud.hand })}</span>
            {toolbar}{house.seal}
          </div>
          <ActionPlates ref={bar} view={view} enabled={enabled} onAction={send} chaos={myChaos} armed={gag !== null}
            ended={view.phase === 'over' && (onRematch || onLobby || leave) ? (
              <>
                {leave && <button type="button" className="pk-btn primary" onClick={leave.onLeave}>{leave.label}</button>}
                {onRematch && <button type="button" className="pk-btn primary" onClick={onRematch}>{t('poker.table.hud.rematch')}</button>}
                {onLobby && <button type="button" className="pk-btn" onClick={onLobby}>{t('poker.table.hud.lobby')}</button>}
              </>
            ) : undefined}>
            {hudMe && (
              <MeLine view={hud} balance={roll ?? hudMe.chips} result={result} streak={streak} gain={gain} netPaid={netPaid} format={format} />
            )}
            {decision && <TurnPill deadline={myDeadline} />}
          </ActionPlates>
          {choice && (
            <ChoicePanel choice={choice} name={name} onPick={pick}
              onBack={choice.kind === 'pick' ? undefined : () => setPicking(choice.kind === 'wild' && choice.first !== undefined ? { ...choice, first: undefined, moment } : null)} />
          )}
        </div>
        {openSheet !== null && you && (
          <ChaosCardSheet card={you.chaos_hand[openSheet]!} onPlay={() => playCard(openSheet)} onKeep={() => setSheet(null)} />
        )}
        {!ready && !noGL && (
          <div className="pk-veil" role="status">
            <h2>{t('app.name')}</h2>
            <p>{t('poker.table.hud.loading')}</p>
          </div>
        )}
        {noGL && (
          <div className="pk-veil" role="alert">
            <h2>{t('app.name')}</h2>
            <p>{t('poker.table.hud.noGL')}</p>
            <button type="button" className="pk-btn primary" onClick={() => window.location.reload()}>{t('poker.table.hud.reload')}</button>
          </div>
        )}
        {dragLabel && <div className="pk-drag-label" data-testid="drag-label" aria-hidden style={{ left: dragLabel.x, top: dragLabel.y }}>{dragLabel.text}</div>}
        {veil}
        {house.over}
      </div>
      <SrTable view={hud} names={display} format={format} peek={peek} />
      <p ref={live} className="sr-only" aria-live="polite" />
    </div>
  )
}
