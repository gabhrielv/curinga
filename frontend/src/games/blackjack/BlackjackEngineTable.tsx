import { type PointerEvent as ReactPointerEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePrefersReducedMotion } from '../../design/motion'
import type { ErrorInfo } from '../../net/errors'
import type { ActionPayload, BlackjackActionKind, BlackjackView } from '../../net/protocol'
import { useRewardStore } from '../../rewards/store'
import { sample, sound } from '../kit/audio'
import { paintArt } from '../kit/render/art'
import { TableRenderer } from '../kit/render/Renderer'
import { Bar, type BarMode, MeLine, TurnPill } from './hud/Bar'
import './hud/bj.css'
import { Cartouche } from './hud/Cartouche'
import { Corner } from './hud/Corner'
import { type KeyTarget, KeyTargets } from './hud/KeyTargets'
import { PickPanel } from './hud/PickPanel'
import { type Answer, ReadPanel } from './hud/ReadPanel'
import * as bets from './scene/bets'
import { BlackjackScene } from './scene/BlackjackScene'
import { attachGestures } from './scene/gestures'
import { askHands, type HandLook, handOpen, openHand, readInPlay } from './scene/hand'
import { handLabel, myLines, type Words } from './scene/labels'
import { TRAY_DENS, type TrayDen } from './scene/layout'
import { EVENT, modelOf, type SeatInfo } from './scene/model'
import { fanOpen, pillAt } from './scene/place'
import type { Stage } from './scene/stage'
import { type CartoucheState, MESSAGE_MS, TableController } from './scene/sync'
import { baseId, whyNot } from './scene/why'
import { cardFaces, makeWords } from './words'

export interface BlackjackEngineTableProps {
  view: BlackjackView
  names: string[]
  /** seat -> epoch ms when that seat's decision times out (the server decides). */
  deadlines?: Record<string, number>
  /** Omitted: the table only watches (the match is over, the room is paused, or I am not seated). */
  onAction?: (action: ActionPayload) => void
  /** The room's pause button, set in the corner. */
  toolbar?: ReactNode
  /** A veil over the table (the pause). */
  veil?: ReactNode
  /** When the match was paused (epoch ms), or null: the table and its clocks stand still. */
  pausedAt?: number | null
  /** The server's last refusal, said on the cartouche. */
  refused?: ErrorInfo | null
  /** The connection dropped and is coming back. */
  reconnecting?: boolean
  /** Whether this match plays chaos events (the room's setting: the view does not say). */
  chaos?: boolean
  /** After the end: a rematch (for the host) and back to the room, where the podium is. */
  onRematch?: () => void
  onLobby?: () => void
}

const NO_DEADLINES: Record<string, number> = {}
/** The table sends the chips in my circle this long before the bet's deadline (spec §5.5). */
const BET_EARLY_MS = 1500
/** The room a drag's label keeps from the screen's sides, in CSS px. */
const LABEL_EDGE = 8
const wordKey = (group: 'face' | 'rule', id: string) => `blackjack.table.${group}.${baseId(id).replace('blackjack.', '')}`
const faceKey = (id: string) => wordKey('face', id)
const SHUT: HandLook = { open: false, picked: null, ask: null }

/**
 * The 21 on the phone (spec 2026-11-09): one WebGL canvas, "Os círculos impressos" seen from straight
 * above, staged from the server's views by the table's controller, with the HUD over it: the chaos
 * cartouche, the round and the pause, the bar of plates, my balance, the pill of whose turn it is, the
 * panel of a chaos card I lift, and transparent targets over what is tapped on the canvas. The chips I
 * put in my circle are mine until Apostar sends them (plan decision 8). The HUD follows the view the
 * table shows, not the newest one, so nothing runs ahead of the staging.
 */
export function BlackjackEngineTable(props: BlackjackEngineTableProps) {
  const { view, names, deadlines = NO_DEADLINES, onAction, toolbar, veil, pausedAt = null, refused = null, reconnecting = false, chaos = true, onRematch, onLobby } = props
  const { t, i18n } = useTranslation()
  const reduced = usePrefersReducedMotion()
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const cartouche = useRef<HTMLDivElement>(null)
  const live = useRef<HTMLParagraphElement>(null)
  const ctlRef = useRef<TableController | null>(null)
  /** The scene and its stage once the engine is ready (null while it starts, or without WebGL 2). */
  const [engine, setEngine] = useState<{ scene: BlackjackScene; stage: Stage } | null>(null)
  const scene = engine?.scene ?? null
  /** The last view given to the controller. */
  const applied = useRef<BlackjackView | null>(null)
  const [failed, setFailed] = useState(false)
  const [told, setTold] = useState<BlackjackView | null>(null)
  const [decision, setDecision] = useState(false)
  const [cart, setCart] = useState<CartoucheState | null>(null)
  const [pill, setPill] = useState<string | null>(null)
  const [roll, setRoll] = useState<number | null>(null)
  const [gain, setGain] = useState<{ v: number; key: number } | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [fire, setFire] = useState(false)
  /** My chips in the circle, not sent yet; whether the bet went; the view I last acted on. */
  const [circle, setCircle] = useState(0)
  const [betSent, setBetSent] = useState(false)
  /** The last bet I sent in this match (Repetir's, when the round's end has none of mine). */
  const [lastSent, setLastSent] = useState(0)
  const [actedOn, setActedOn] = useState<BlackjackView | null>(null)
  const [pick, setPick] = useState<{ index: number; moment: string } | null>(null)
  /** Own-turn rules: my chaos cards open, the one I read, the hands it asks about (the scene's, but
   * for a card I just played, which stays up until its view). */
  const [look, setLook] = useState<HandLook>(SHUT)
  /** Own-turn rules: a card in play that I read, who played it, and which rule of the cartouche it is. */
  const [shared, setShared] = useState<{ id: string; by: string; rule?: number } | null>(null)
  const [drag, setDrag] = useState<{ text: string; x: number; y: number } | null>(null)
  const dragLabel = useRef<HTMLDivElement>(null)
  const [, setLayout] = useState(0)

  const me = view.you?.seat ?? null
  const format = useCallback((n: number) => new Intl.NumberFormat(i18n.language).format(n), [i18n.language])
  const seats: SeatInfo[] = names.map((name, seat) => ({ name: seat === me ? t('blackjack.table.hud.you') : name, style: null }))
  const words = makeWords(t, format, (seat) => seats[seat]?.name ?? `#${seat + 1}`)
  // what the engine reads lives in refs: it is made once and reads the latest words, names and locale
  const seatsRef = useRef(seats)
  const wordsRef = useRef<Words>(words)
  const tRef = useRef(t)
  const meRef = useRef(me)
  const reducedRef = useRef(reduced)
  useLayoutEffect(() => {
    seatsRef.current = seats
    wordsRef.current = words
    tRef.current = t
    reducedRef.current = reduced
  })

  // a word for a moment on the cartouche's second line, and for the screen readers
  const noteTimer = useRef(0)
  const say = useCallback((text: string) => {
    setNote(text)
    if (live.current) live.current.textContent = text
    window.clearTimeout(noteTimer.current)
    noteTimer.current = window.setTimeout(() => setNote(null), MESSAGE_MS)
  }, [])
  useEffect(() => () => window.clearTimeout(noteTimer.current), [])

  // my balance counts when chips come to me, with the coins' ticks; a round's count holds its end
  // until the table shows the view that says it
  const rollRef = useRef(0)
  const balance = useRef<HTMLDivElement>(null)
  const rollBalance = useCallback((from: number, to: number, ms: number, hold: boolean) => {
    cancelAnimationFrame(rollRef.current)
    const end = () => setRoll(hold ? to : null)
    if (reducedRef.current || ms <= 0 || typeof requestAnimationFrame !== 'function') { end(); return }
    balance.current?.querySelector('.bj-bal')?.animate?.([{ transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 500, easing: 'cubic-bezier(.34, 1.56, .64, 1)' })
    const t0 = performance.now()
    let lastTick = 0, n = 0
    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / ms), e = 1 - (1 - u) * (1 - u)
      setRoll(Math.round(from + (to - from) * e))
      if (to > from && now - lastTick > 60) { lastTick = now; sound('coin', n++) }
      if (u < 1) rollRef.current = requestAnimationFrame(step)
      else end()
    }
    rollRef.current = requestAnimationFrame(step)
  }, [])
  const stopRoll = () => { cancelAnimationFrame(rollRef.current); setRoll(null) }
  useEffect(() => () => cancelAnimationFrame(rollRef.current), [])

  // the engine lives as long as the table (made again for a change of motion)
  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    let alive = true
    let raf = 0
    const fail = () => {
      if (!alive) return
      useRewardStore.getState().setBusy(false) // no ceremony to wait for
      setFailed(true)
    }
    let renderer: TableRenderer
    try {
      renderer = new TableRenderer(cv, { art: () => paintArt(cardFaces(tRef.current), { cardStyle: 'jumbo', tokens: true, cols: 12, jokers: true }) })
    } catch {
      void Promise.resolve().then(fail)
      return () => { alive = false }
    }
    const proxy = new Proxy({} as Words, { get: (_, key) => (wordsRef.current as unknown as Record<string | symbol, unknown>)[key] })
    const sc = new BlackjackScene({ renderer, words: proxy, reduced })
    const refresh = () => setDecision(ctlRef.current?.myDecision ?? false)
    const ctl = new TableController({
      scene: sc, seat: meRef.current, seats: () => seatsRef.current,
      staging: (busy) => { useRewardStore.getState().setBusy(busy); refresh() },
      onBalance: (from, to, ms) => rollBalance(from, to, ms, true),
      onGain: (v) => setGain({ v, key: performance.now() }),
      onLive: (text) => { if (live.current) live.current.textContent = text },
      onCartouche: setCart,
      onPill: setPill,
      cartoucheRect: () => {
        const r = cartouche.current?.getBoundingClientRect(), s = stage.current?.getBoundingClientRect()
        return r && s ? new DOMRect(r.x - s.x, r.y - s.y, r.width, r.height) : null
      },
      told: (v) => {
        setTold(v)
        refresh()
        const lies = sc.table
        if (lies) setLook({ open: lies.open, picked: lies.picked, ask: lies.ask })
        if (!lies?.read) setShared(null)
        // a view that carries my bet (or a round in play) takes my circle's chips over; any new view ends a count
        const mine = meRef.current === null ? undefined : v.seats[meRef.current]
        if (v.phase !== 'betting' || (mine?.bet ?? null) !== null) { setCircle(0); setBetSent(false) }
        cancelAnimationFrame(rollRef.current)
        setRoll(null)
      },
    })
    ctlRef.current = ctl
    const fit = () => {
      const r = stage.current?.getBoundingClientRect()
      sc.resize(r?.width || window.innerWidth, r?.height || window.innerHeight, Math.min(3, window.devicePixelRatio || 1))
      setLayout((k) => k + 1)
    }
    void renderer.init().then(() => {
      if (!alive) return
      fit()
      setEngine({ scene: sc, stage: ctl.stage })
      let last = performance.now(), slow = 0, avg = 1 / 60, frame = 0
      const loop = (now: number) => {
        if (!alive) return
        const dt = Math.min(0.05, (now - last) / 1000)
        last = now
        // a slow device keeps its resolution and drops effects for the rest of the match
        avg = avg * 0.95 + dt * 0.05
        if (!renderer.light && avg > 1 / 22) { if (++slow > 180) renderer.setLight(true) } else slow = 0
        sc.step(dt)
        if (!renderer.light || frame++ % 2 === 0) sc.render()
        raf = requestAnimationFrame(loop)
      }
      if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(loop)
    }).catch(fail)
    window.addEventListener('resize', fit)
    return () => {
      alive = false
      if (raf) cancelAnimationFrame(raf)
      window.removeEventListener('resize', fit)
      ctl.dispose()
      sc.dispose()
      ctlRef.current = null
      applied.current = null
      setEngine(null)
    }
  }, [reduced, rollBalance])

  // each new view goes to the controller once; the pause holds the staging still
  useEffect(() => {
    if (!scene || applied.current === view) return
    applied.current = view
    ctlRef.current?.apply(view, deadlines)
  }, [view, deadlines, scene])
  useEffect(() => { if (scene) ctlRef.current?.setPaused(pausedAt) }, [pausedAt, scene])
  // the match ends: the victory screen waits for the ceremony on the table (set before the browser
  // paints, so it never flashes over the table)
  const phaseSeen = useRef(view.phase)
  useLayoutEffect(() => {
    const end = view.phase === 'over' || view.phase === 'discarding'
    if (end && phaseSeen.current !== view.phase && scene) useRewardStore.getState().setBusy(true)
    phaseSeen.current = view.phase
  }, [view.phase, scene])
  useEffect(() => () => useRewardStore.getState().setBusy(false), [])

  useEffect(() => { if (!gain) return; const id = window.setTimeout(() => setGain(null), 2000); return () => window.clearTimeout(id) }, [gain])
  // the cartouche lights when an event enters or a card lands in it
  const fires = cart?.fire ?? 0
  const seenFire = useRef(fires)
  useEffect(() => {
    if (fires > seenFire.current && !reduced) { seenFire.current = fires; setFire(true); const id = window.setTimeout(() => setFire(false), 1100); return () => window.clearTimeout(id) }
    seenFire.current = fires
  }, [fires, reduced])

  /* ---------- what the table shows ---------- */
  const hud = told ?? view
  const you = hud.you
  const legal: readonly BlackjackActionKind[] = you?.legal ?? []
  const mySeat = me === null ? undefined : hud.seats[me]
  const myHands = mySeat?.hands ?? []
  const myChips = mySeat?.chips ?? 0
  const myBetIn = mySeat?.bet ?? null
  const turnHand = hud.phase === 'playing' && me !== null && hud.turn?.seat === me ? myHands[hud.turn.hand] : undefined
  const paused = pausedAt !== null
  const canAct = onAction !== undefined && !paused
  const minBet = you?.bet_limits.min ?? hud.min_bet
  const fresh = actedOn !== told
  let mode: BarMode = 'wait'
  if (hud.phase === 'over' && (onRematch || onLobby)) mode = 'over'
  else if (onAction && !betSent && hud.phase === 'betting' && legal.includes('bet') && myBetIn === null) mode = 'bet'
  else if (decision && fresh && turnHand?.bust_pending && legal.includes('accept_bust')) mode = 'insure'
  else if (decision && fresh && turnHand && (legal.includes('hit') || legal.includes('stand'))) mode = 'play'
  // my chips in play: the circle's or my bet while bets are open, my hands' bets in a round
  // (a surrendered hand's refund is back in my balance already, its other half gone to the house)
  const inPlay = hud.phase === 'betting' ? (myBetIn ?? circle) : hud.phase === 'playing' ? myHands.reduce((a, h) => a + (h.surrendered ? h.bet - h.refund : h.bet), 0) : 0
  const shown = roll ?? Math.max(0, myChips - inPlay)
  const model = me === null ? null : modelOf(hud, me, seats)
  if (model && hud.phase === 'betting' && model.seats[0]!.bet === null) model.seats[0]!.bet = circle
  const lines = model ? myLines(model, minBet, words) : []
  const mineLast = me === null ? undefined : hud.last_round?.seats.find((s) => s.seat === me)?.hands[0]
  const lastBet = mineLast ? (mineLast.doubled ? mineLast.bet / 2 : mineLast.bet) : lastSent
  const chaosHand = you?.chaos_hand ?? []
  const discarding = hud.phase === 'discarding' && legal.includes('discard_card')
  const ownTurn = hud.plays !== undefined
  const fan = !ownTurn && model !== null && fanOpen(model) && chaosHand.length > 0
  const moment = `${hud.round}:${hud.phase}:${chaosHand.join(',')}`
  const openPick = pick && pick.moment === moment && fan ? pick.index : null
  // own-turn rules: my cards open to read, and the one I read
  const opened = ownTurn && model !== null && handOpen(model, look)
  const reading = ownTurn && look.picked !== null && look.picked < chaosHand.length ? look.picked : null
  const playsNow = ownTurn && canAct && (mode === 'play' || mode === 'insure')

  // the server's refusals, and a dropped connection, said on the cartouche; what I sent may be sent again
  const firstRefusal = useRef(refused)
  useEffect(() => {
    if (!refused || refused === firstRefusal.current) return
    say(t(`errors.${refused.code}`, { defaultValue: refused.message }))
    setBetSent(false)
    setActedOn(null)
    if (engine) { bets.pick(engine.stage, null); if (ownTurn) openHand(engine.stage, false) }
    setLook(SHUT)
  }, [refused]) // eslint-disable-line react-hooks/exhaustive-deps
  // a full hand at the match's end: once, how to make room
  const discardSaid = useRef(false)
  useEffect(() => { if (discarding && !discardSaid.current) { discardSaid.current = true; say(t('blackjack.table.hud.fullHand')) } }, [discarding, say, t])

  /* ---------- what I do ---------- */
  const stageOf = () => engine?.stage ?? null
  const tossChip = (den: TrayDen) => {
    const st = stageOf()
    if (!st || mode !== 'bet' || !canAct) return
    if (circle + den > myChips) { say(t('blackjack.table.hud.short')); return }
    stopRoll()
    setCircle(circle + den)
    bets.toss(st, den)
    sample('chips-handle', 0.3)
  }
  const clearBet = () => {
    const st = stageOf()
    if (!st || !circle || !canAct) return
    const from = myChips - circle
    setCircle(0)
    void bets.chipsBack(st)
    sample('chips-handle', 0.5)
    rollBalance(from, myChips, 500, false)
  }
  const repeatBet = () => {
    const st = stageOf()
    if (!st || mode !== 'bet' || !canAct) return
    const want = Math.min(lastBet, myChips)
    if (want <= circle) return
    stopRoll()
    bets.tossAmount(st, want - circle)
    setCircle(want)
  }
  const placeBet = () => {
    if (mode !== 'bet' || !canAct || circle < minBet) return
    setBetSent(true)
    setLastSent(circle)
    sample('chips-stack', 0.5)
    onAction?.({ kind: 'bet', amount: circle })
  }
  const act = (kind: BlackjackActionKind) => {
    if (!canAct || (mode !== 'play' && mode !== 'insure')) return
    setActedOn(told)
    onAction?.({ kind })
  }
  // the bet in my circle goes 1.5 s before the bet's deadline, if it reaches the minimum (never while paused)
  const placeRef = useRef(placeBet)
  useLayoutEffect(() => { placeRef.current = placeBet })
  const myDeadline = me === null ? undefined : deadlines[String(me)]
  useEffect(() => {
    if (mode !== 'bet' || !canAct || circle < minBet || myDeadline === undefined) return
    const id = window.setTimeout(() => placeRef.current(), Math.max(0, myDeadline - BET_EARLY_MS - Date.now()))
    return () => window.clearTimeout(id)
  }, [mode, canAct, circle, minBet, myDeadline])

  // a drag's label rides over the finger, and stays whole on the screen (my circle lies by its right edge)
  useLayoutEffect(() => {
    const el = dragLabel.current
    if (!el || !drag) return
    const half = el.offsetWidth / 2, w = stage.current?.clientWidth || window.innerWidth
    el.style.left = `${Math.max(half + LABEL_EDGE, Math.min(drag.x, w - half - LABEL_EDGE))}px`
  }, [drag])

  // the casino's signals on the felt (two taps, a swipe, my pile dragged): what the plates do, while
  // the decision is mine; their drag shows its label as the undo drag does
  const signals = useRef({ legal: [] as readonly BlackjackActionKind[], act })
  // a card played stays up until the view that says so stages it
  const playCard = (o: { index: number; choice?: number; hand?: number }) => {
    if (!playsNow) return
    setActedOn(told)
    setLook(SHUT)
    onAction?.({ kind: 'play_card', ...o })
  }
  // the Bandeira branca I hold: the finger's line behind my bet plays it (own-turn rules)
  const flagAt = ownTurn ? you?.playable_cards.find((i) => baseId(chaosHand[i] ?? '') === EVENT.flag) : undefined
  useLayoutEffect(() => {
    // while I read my cards a tap on the felt closes them, and asks for nothing
    const mine = mode === 'play' && canAct && !opened && reading === null && shared === null ? legal : []
    signals.current = flagAt === undefined || !mine.length ? { legal: mine, act }
      : { legal: [...mine, 'surrender'], act: (kind) => { if (kind === 'surrender') playCard({ index: flagAt }); else act(kind) } }
  })
  useEffect(() => {
    const cv = canvas.current
    if (!scene || !cv) return
    return attachGestures(cv, scene, {
      legal: () => signals.current.legal,
      act: (kind) => signals.current.act(kind),
      label: (text, x, y) => setDrag(text === null ? null : { text, x, y }),
    })
  }, [scene])
  // the mockup's keys on my decision: H = Pedir, S = Parar, D = Dobrar (P is the room's pause, spec §6)
  useEffect(() => {
    const keys: Record<string, BlackjackActionKind> = { h: 'hit', s: 'stand', d: 'double' }
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target instanceof HTMLElement ? e.target : null
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return
      const kind = keys[e.key.toLowerCase()]
      if (kind && signals.current.legal.includes(kind)) signals.current.act(kind)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  /* ---------- my chaos cards under the own-turn rules ---------- */
  const openCards = (on: boolean) => {
    const st = stageOf()
    if (!st || paused) return
    closeInPlay(st)
    openHand(st, on)
    setLook({ open: on, picked: null, ask: null })
  }
  const readCard = (index: number) => {
    const st = stageOf()
    if (!st || paused) return
    if (discarding && index === chaosHand.length - 1) { say(t('blackjack.table.hud.newStays')); return }
    bets.pick(st, index)
    setLook({ open: look.open, picked: index, ask: null })
  }
  /** A card in play read where mine would be: the cartouche's rules in turn, a marked player's, the stake. */
  const closeInPlay = (st: Stage) => {
    if (shared === null) return
    readInPlay(st, null)
    setShared(null)
  }
  const readTable = (id: string, by: string, rule?: number) => {
    const st = stageOf()
    if (!st || paused) return
    readInPlay(st, id)
    setLook(SHUT)
    setShared({ id, by, rule })
  }
  const playedBy = (owner: number | null) => (owner === me ? t('blackjack.table.hud.youPlayed') : t('blackjack.table.hud.playedBy', { name: seats[owner ?? -1]?.name ?? '' }))
  const readRule = () => {
    const rules = hud.events.active, i = shared?.rule === undefined ? 0 : (shared.rule + 1) % rules.length, e = rules[i]
    if (e) readTable(e.id, playedBy(e.owner), i)
  }
  /** One step back: the question or the card I read goes back among the open ones, then those to the felt. */
  const stepBack = () => {
    const st = stageOf()
    if (!st || paused) return
    if (shared !== null) { closeInPlay(st); return }
    if (reading === null) { if (look.open) openCards(false); return }
    if (look.ask) askHands(st, null)
    bets.pick(st, null)
    setLook({ open: look.open, picked: null, ask: null })
  }
  /** Jogar, a number's plate, or a hand's: the card goes once it has all it asks for. */
  const answer = (value?: number) => {
    const st = stageOf()
    if (reading === null || !st) return
    if (discarding) { if (canAct) { setLook(SHUT); onAction?.({ kind: 'discard_card', index: reading }) } return }
    if (!playsNow) return
    const needs = you?.needs?.[reading]
    if (look.ask) playCard({ index: reading, hand: value })
    else if (needs?.choice) playCard({ index: reading, choice: value })
    else if (needs?.hand && needs.hand.length > 1) {
      askHands(st, needs.hand)
      setLook({ ...look, ask: needs.hand })
      sound('ping', 2)
    } else playCard({ index: reading })
  }
  const stepRef = useRef(stepBack)
  useLayoutEffect(() => { stepRef.current = stepBack })
  useEffect(() => {
    if (!opened && reading === null && shared === null) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') stepRef.current() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [opened, reading, shared])

  // my chaos cards: a tap lifts one to the stage with its panel
  const tapCard = (index: number) => {
    const st = stageOf()
    if (!st || !fan || paused) return
    if (discarding && index === chaosHand.length - 1) { say(t('blackjack.table.hud.newStays')); return }
    setPick({ index, moment })
    bets.pick(st, index)
  }
  const closePick = () => {
    const st = stageOf()
    setPick(null)
    if (st) bets.pick(st, null)
  }
  // played or discarded: the card stays up until the view that says so stages it
  const playPicked = () => {
    if (openPick === null || !canAct) return
    setPick(null)
    onAction?.({ kind: discarding ? 'discard_card' : 'play_card', index: openPick })
  }

  /** A bust under the own-turn rules: the Seguro is the only card I may play. */
  const useSeguro = () => { const index = you?.playable_cards[0]; if (index !== undefined) playCard({ index }) }
  /** "Mão 2 · 12", as its plate on the felt counts it. */
  const handWords = (h: number) => {
    const hd = model?.seats[0]?.hands[h]
    return t('blackjack.table.choice.hand', { n: h + 1, total: hd ? handLabel(hd, hud.target) : '' })
  }

  // my pile dragged off the circle takes the bet back; let go on the circle, it stays
  const startDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const st = stageOf()
    if (!st || !scene || mode !== 'bet' || !canAct || circle <= 0) return
    e.preventDefault()
    const box = e.currentTarget.closest('.bj-stage')?.getBoundingClientRect()
    const xy = (ev: { clientX: number; clientY: number }): [number, number] => [ev.clientX - (box?.left ?? 0), ev.clientY - (box?.top ?? 0)]
    const R = scene.renderer
    const [x, y] = xy(e)
    const amount = circle, from = myChips - circle
    bets.liftPile(st, R.toWorld(x, y, 0.1))
    setDrag({ text: t('blackjack.table.hud.takeBack'), x, y })
    const move = (ev: PointerEvent) => {
      const [mx, my] = xy(ev)
      bets.movePile(st, R.toWorld(mx, my, 0.1))
      setDrag({ text: t(scene.overCircle(mx, my) ? 'blackjack.table.hud.takeBack' : 'blackjack.table.hud.dropToTake'), x: mx, y: my })
    }
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setDrag(null)
      const [ux, uy] = xy(ev)
      if (ev.type === 'pointercancel' || scene.overCircle(ux, uy)) { void bets.dropPile(st, null); return }
      setCircle(0)
      void bets.dropPile(st, R.toWorld(ux, uy, 0.1))
      sample('chips-handle', 0.4)
      rollBalance(from, from + amount, 500, false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  /* ---------- what can be tapped on the canvas now, where the scene drew it ---------- */
  const targets: KeyTarget[] = []
  if (scene?.table && me !== null) {
    if (mode === 'bet') {
      for (const den of TRAY_DENS) {
        const rect = scene.screenRect({ kind: 'tray', den })
        if (rect) targets.push({ id: `tray-${den}`, rect, label: t('blackjack.table.hud.chip', { amount: format(den) }), does: { kind: 'tray', den } })
      }
    }
    const ring = scene.screenRect({ kind: 'circle' })
    if (ring) {
      const pile = mode === 'bet' && circle > 0
      targets.push({ id: 'circle', rect: ring, label: t(pile ? 'blackjack.table.hud.takeBack' : 'blackjack.table.hud.circle'), does: pile ? { kind: 'circle' } : null })
    }
    if (hud.phase === 'playing') {
      myHands.forEach((_, h) => {
        const rect = scene.screenRect({ kind: 'myCards', hand: h })
        const asked = reading !== null && look.ask?.includes(h)
        if (rect) targets.push({ id: `hand-${h}`, rect, label: asked ? handWords(h) : t('blackjack.table.hud.myCards'), does: asked ? { kind: 'hand', hand: h } : null })
      })
    }
    if (fan) {
      chaosHand.forEach((id, j) => {
        const rect = scene.screenRect({ kind: 'chaos', index: j })
        if (rect) targets.push({ id: `chaos-${j}`, rect, label: t(`${faceKey(id)}.name`), does: { kind: 'chaos', index: j } })
      })
    }
  }

  if (scene?.table && ownTurn && chaosHand.length > 0 && reading === null) {
    const each = opened ? chaosHand.map((id, index) => ({ id: `chaos-${index}`, of: { kind: 'chaos', index } as const, label: t(`${faceKey(id)}.name`) }))
      : [{ id: 'chaos-hand', of: { kind: 'chaosHand' } as const, label: t('blackjack.table.hud.chaosHand') }]
    for (const { id, of, label } of each) {
      const rect = scene.screenRect(of)
      if (rect) targets.push({ id, rect, label, does: of })
    }
  }

  // the cards in play: a marked player's tag, and the Draft's stake
  if (scene?.table && ownTurn && reading === null && !opened) {
    for (const s of hud.seats) {
      const id = s.seat === me ? undefined : scene.table.marks[scene.table.layout.placeOf(s.seat)]?.at(-1)
      const rect = id ? scene.screenRect({ kind: 'seat', seat: s.seat }) : null
      if (id && rect) targets.push({ id: `seat-${s.seat}`, rect, label: t('blackjack.table.hud.readSeat', { name: seats[s.seat]?.name ?? '', card: t(`${faceKey(id)}.name`) }), does: { kind: 'seat', seat: s.seat } })
    }
    const rect = hud.draft.stake ? scene.screenRect({ kind: 'stake' }) : null
    if (rect) targets.push({ id: 'stake', rect, label: t(`${faceKey(hud.draft.stake!)}.name`), does: { kind: 'stake' } })
  }

  /* ---------- the pill and the panel ---------- */
  let pillLabel: string | null = null, pillStrong: string | undefined, pillDeadline: number | undefined, warn = false
  /** "Vez de <b>Bia</b>", "Mão cheia: <b>descarte uma</b>": what follows the label stands out. */
  const lead = (text: string, head: string) => {
    if (head && text.startsWith(head) && text.length > head.length) { pillLabel = head.trim(); pillStrong = text.slice(head.length) } else pillLabel = text
  }
  if (openPick === null && reading === null && shared === null) {
    if (mode === 'bet') { pillLabel = t('blackjack.table.hud.bets'); pillDeadline = myDeadline }
    else if (mode === 'insure') { pillLabel = t('blackjack.table.hud.insureAsk'); pillDeadline = myDeadline; warn = true }
    else if (mode === 'play') { pillLabel = t('blackjack.table.hud.yourTurn'); pillDeadline = myDeadline; warn = true }
    else if (discarding) { const text = t('blackjack.table.hud.discardPill'); lead(text, text.slice(0, text.indexOf(': ') + 2)) }
    else if (pill) lead(pill, t('blackjack.table.turnOf', { name: '' }))
  }
  const layout = scene?.layout ?? null
  // over my cards; higher over a split's plates; a free split raises it a step in from the right, as the white flag does
  const spot = layout ? pillAt(layout, { hands: myHands.length, playing: hud.phase === 'playing', extra: Boolean(model?.marks.extraHands), flag: Boolean(model?.rules.surrender) }) : null
  const pillBottom = spot?.bottom ?? 0, pillRight = spot?.right ?? undefined
  let panel: ReactNode = null
  if (openPick !== null && you) {
    const id = chaosHand[openPick]!
    const playable = !discarding && legal.includes('play_card') && you.playable_cards.includes(openPick)
    const why = discarding || playable ? null
      : t(!chaos ? 'blackjack.table.hud.cardsStay' : hud.round >= hud.total_rounds ? 'blackjack.table.hud.lastRound' : 'blackjack.table.hud.notNow')
    const desc = discarding ? t('blackjack.table.hud.discardAsk') : t('blackjack.table.hud.pickDesc', { rule: `${t(`${faceKey(id)}.line1`)} ${t(`${faceKey(id)}.line2`)}` })
    const bottom = scene?.pickBottom() ?? null
    panel = (
      <PickPanel name={t(`${faceKey(id)}.name`)} desc={desc} why={why} top={bottom === null ? null : bottom + 10} discard={discarding}
        onPlay={playable || discarding ? playPicked : undefined} onKeep={closePick} />
    )
  }
  if (reading !== null && you) {
    const id = chaosHand[reading]!, needs = you.needs?.[reading]
    const why = discarding ? null : whyNot(hud, reading)
    const choices: Answer[] | undefined = needs?.choice?.map((n) => ({ value: n, label: t(`blackjack.table.choice.${baseId(id) === EVENT.moving ? 'limit' : n > 17 ? 'hits' : 'stands'}`, { n }) }))
    panel = (
      <ReadPanel name={t(`${faceKey(id)}.name`)} rule={t(wordKey('rule', id))} at={scene?.readPanel() ?? null} discard={discarding}
        why={discarding ? t('blackjack.table.hud.discardAsk') : why && t(`blackjack.table.why.${why}`, { target: hud.target })}
        choices={choices} hands={look.ask?.map((h) => ({ value: h, label: handWords(h) }))}
        busy={!discarding && !playsNow} onPlay={why === null && onAction ? answer : undefined} onClose={stepBack} />
    )
  }

  if (shared !== null && reading === null) {
    panel = <ReadPanel name={t(`${faceKey(shared.id)}.name`)} rule={t(wordKey('rule', shared.id))} why={null} owner={shared.by} at={scene?.readPanel() ?? null} onClose={stepBack} />
  }

  return (
    <div className="bj-table" role="region" aria-label={t('blackjack.table.aria')}>
      {/* a tap on the felt closes a lifted card, or (while the decision is not mine) finishes the staging at once */}
      <div ref={stage} className="bj-stage" onPointerDown={(e) => {
        if (e.target !== canvas.current) return
        if (openPick !== null) closePick()
        else if (reading !== null || shared !== null || (opened && !discarding)) stepBack()
        else if (!decision) ctlRef.current?.skip()
      }}>
        <canvas ref={canvas} aria-hidden />
        <div inert={paused}>
          <KeyTargets targets={targets}
            onTap={(k, keyed) => {
              const d = k.does
              if (d?.kind === 'tray') tossChip(d.den)
              else if (d?.kind === 'circle') { if (keyed) clearBet() } // a finger drags the pile instead
              else if (d?.kind === 'chaos') { if (ownTurn) readCard(d.index); else tapCard(d.index) }
              else if (d?.kind === 'chaosHand') openCards(true)
              else if (d?.kind === 'hand') answer(d.hand)
              else if (d?.kind === 'seat') { const id = scene?.table?.marks[scene.table.layout.placeOf(d.seat)]?.at(-1); if (id) readTable(id, playedBy(d.seat)) }
              else if (d?.kind === 'stake') { if (hud.draft.stake) readTable(hud.draft.stake, t('blackjack.table.hud.stake')) }
            }}
            onPress={(k, e) => { if (k.does?.kind === 'circle') startDrag(e) }} />
          <Cartouche ref={cartouche} state={cart} chaos={chaos} note={reconnecting ? t('room.reconnecting') : note} fire={fire}
            onRead={ownTurn && hud.events.active.length ? readRule : undefined} />
          <Corner round={hud.round} total={hud.total_rounds} said={chaos && cart?.round === true}>{toolbar}</Corner>
          <Bar mode={mode} circle={circle} min={minBet} canRepeat={lastBet > 0 && myChips >= minBet} onRepeat={repeatBet} onClear={clearBet} onBet={placeBet}
            legal={legal} twoCards={turnHand?.cards.length === 2} onAction={act} onInsure={ownTurn ? useSeguro : undefined} onRematch={onRematch} onLobby={onLobby} format={format}>
            {mySeat && <div ref={balance}><MeLine balance={shown} gain={gain} lines={lines} format={format} /></div>}
          </Bar>
          {pillLabel && layout && <TurnPill label={pillLabel} strong={pillStrong} deadline={pillDeadline} bottom={pillBottom} right={pillRight} warn={warn && !paused} />}
          {panel}
        </div>
        {drag && <div ref={dragLabel} className="bj-drag-label" data-testid="drag-label" aria-hidden style={{ top: drag.y }}>{drag.text}</div>}
        {!scene && !failed && (
          <div className="bj-veil" role="status">
            <h2>{t('app.name')}</h2>
            <p>{t('blackjack.table.hud.loading')}</p>
          </div>
        )}
        {failed && (
          <div className="bj-veil" role="alert">
            <h2>{t('app.name')}</h2>
            <p>{t('blackjack.table.hud.noGL')}</p>
            <button type="button" className="bj-btn primary" onClick={() => window.location.reload()}>{t('blackjack.table.hud.reload')}</button>
          </div>
        )}
        {veil}
      </div>
      <p ref={live} className="sr-only" aria-live="polite" />
    </div>
  )
}
