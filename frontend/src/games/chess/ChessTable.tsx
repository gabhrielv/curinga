import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMedia } from '../../design/useMedia'
import { usePrefersReducedMotion } from '../../design/motion'
import type { ErrorInfo } from '../../net/errors'
import type { ActionPayload, ChessAnalysis, ChessCardsView, ChessPlayView, ChessView } from '../../net/protocol'
import { useRewardStore } from '../../rewards/store'
import { SFX } from './audio'
import { bookEvents, bookMoves, chaosNotes, endWords, eventWords, noteWords, openingEvents, type BookEvent } from './book'
import { BookText } from './BookText'
import { stagingFor } from './cards'
import { Cartouche } from './cards/Cartouche'
import './cards/cards.css'
import { type Choice, choiceOf, choiceOfOffers, openPick, type Pick, toggle } from './cards/chooser'
import { STAGE_SECONDS } from './cards/common'
import { baseOf, capital, cardWords } from './cards/deck'
import { Hand } from './cards/Hand'
import { Marks } from './cards/Marks'
import { Offers } from './cards/Offers'
import { Pickbar } from './cards/Pickbar'
import { RulePanel } from './cards/RulePanel'
import { StageCard } from './cards/StageCard'
import './chess.css'
import { FlatBoard } from './FlatBoard'
import { clocksNow, hudData, reviewLines } from './hud'
import { KeySquares, type KeySquare } from './KeySquares'
import { ChessScene, fmtClock, setSceneTranslator } from './scene/Scene'
import { type Bands, type Color, type ScenePiece, TYPE_KIND } from './scene/state'
import { TableController, type Words } from './scene/sync'
import { BookSheet, PromotionSheet } from './sheets'
import { changedPiece } from './squares'
import { type TableView, tableView } from './tableView'

export interface ChessTableProps {
  view: ChessView | ChessCardsView
  names: string[]
  /** seat -> epoch ms when that seat's clock falls (the server decides). */
  deadlines?: Record<string, number>
  /** The bot's level when the other seat is the AI ("beginner" | "club" | "strong"). */
  botLevel?: string | null
  onAction?: (action: ActionPayload) => void
  /** The pause button, set in the table's corner. */
  toolbar?: ReactNode
  /** A veil over the table (the pause). */
  veil?: ReactNode
  /** After the end: a rematch (for the host) and back to the room. */
  onRematch?: () => void
  onLobby?: () => void
  /** When the match was paused (epoch ms), or null: the table and its clocks stand still. */
  pausedAt?: number | null
  /** The end-of-match review, once the server has it. */
  analysis?: ChessAnalysis | null
  /** The seed checked against the commitment in this browser (null: not yet). */
  verified?: boolean | null
  /** The server's last refusal: said on the table; a move of mine it refused frees the table. */
  refused?: ErrorInfo | null
  /** The connection dropped and is coming back. */
  reconnecting?: boolean
}

const PHONE = '(max-width: 699px), (max-aspect-ratio: 3/4)'
/** A low window: the cards of my hand take their lower form (scene `roomBelow`, cards.css). */
const LOW = '(max-height: 760px)'

/**
 * The chess table (spec F3 §8): a real-time WebGL scene of the Salle Privée at night, from the
 * approved mockup "xadrez-motor", with brass and lacquer plates over it. It fills the screen while
 * the match is on. Without WebGL it is a flat board with the same plates.
 */
export function ChessTable(props: ChessTableProps) {
  const { names, deadlines = {}, botLevel, onAction, toolbar, veil, onRematch, onLobby, pausedAt = null, analysis = null, verified = null, refused = null, reconnecting = false } = props
  const view = tableView(props.view)
  const paused = pausedAt !== null
  const { t, i18n } = useTranslation()
  const phone = useMedia(PHONE)
  const low = useMedia(LOW)
  const reduced = usePrefersReducedMotion()
  const root = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const live = useRef<HTMLParagraphElement>(null)
  const popMine = useRef<HTMLSpanElement>(null)
  const popTheirs = useRef<HTMLSpanElement>(null)
  const chaosRef = useRef<HTMLDivElement>(null)
  const cornerRef = useRef<HTMLDivElement>(null)
  const actionsRef = useRef<HTMLDivElement>(null)
  const oppRef = useRef<HTMLDivElement>(null)
  const meRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<ChessScene | null>(null)
  const ctlRef = useRef<TableController | null>(null)
  const [progress, setProgress] = useState<number | null>(0)
  const [flat, setFlat] = useState(false)
  const [bands, setBands] = useState<Bands | null>(null)
  const [squares, setSquares] = useState<KeySquare[]>([])
  const [promotion, setPromotion] = useState<{ options: string[]; resolve: (p: string | null) => void } | null>(null)
  const [armed, setArmed] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  /** The card whose whole rule is open: one of my hand, or one at work on the table. */
  const [reading, setReading] = useState<string | null>(null)
  /** The card whose squares I am choosing on the board, before it is played. */
  const [picking, setPicking] = useState<{ id: string; pick: Pick } | null>(null)
  /** Which of the offered transformations I am looking at. */
  const [looking, setLooking] = useState<number | null>(null)
  /** The view my last card answered: the hand waits for the next one, so a double tap plays one card. */
  const [answered, setAnswered] = useState<TableView | null>(null)
  /** The other side's cards standing before me, one after the other. */
  const [staged, setStaged] = useState<ChessPlayView[]>([])
  /** The card just played, which the cartouche says for a moment. */
  const [news, setNews] = useState<ChessPlayView | null>(null)
  /** The piece just touched: the cartouche says for a moment what it goes back to, if a card changed it. */
  const [touched, setTouched] = useState<string | null>(null)
  const [clocks, setClocks] = useState<Record<Color, string>>({ w: fmtClock(0), b: fmtClock(0) })
  const [selection, setSelection] = useState<{ sq: string; dests: Set<string> } | null>(null)
  /** The history's length when my flat-board move went out: nothing moves until a view passes it. */
  const [flatSent, setFlatSent] = useState<number | null>(null)
  // the wait ends when a view goes past it, or the server refuses
  const [refusalSeen, setRefusalSeen] = useState(refused)
  if (refused !== refusalSeen) { setRefusalSeen(refused); if (refused) { setFlatSent(null); setAnswered(null) } }
  const [wasReconnecting, setWasReconnecting] = useState(reconnecting)
  if (reconnecting !== wasReconnecting) { setWasReconnecting(reconnecting); if (!reconnecting) { setFlatSent(null); setAnswered(null) } }
  if (flatSent !== null && view.history.length !== flatSent) setFlatSent(null)
  const d = hudData(view)
  const mine = useMemo(() => ({ seat: d.mySeat, color: (d.myColor === 'white' ? 'w' : 'b') as Color }), [d.mySeat, d.myColor])
  const oppIsBot = botLevel !== undefined && botLevel !== null
  const oppName = oppIsBot ? t('chess.bot', { level: t(`chess.levels.${botLevel}`) }) : names[d.oppSeat] ?? '…'
  const deadline = view.to_act !== null ? deadlines[String(view.to_act)] ?? null : null
  const sendRef = useRef(onAction)
  sendRef.current = onAction

  // the scene's words: the book is drawn on a canvas outside React, the announcements go to a live region
  useEffect(() => { setSceneTranslator((key, vars) => t(key, vars)) }, [t])
  const named = (p: ScenePiece) => t(`chess.named.${TYPE_KIND[p.type]}_${p.color}`)
  const wordsRef = useRef<Words | null>(null)
  wordsRef.current = {
    capture: (a, v) => t('chess.say.capture', { attacker: named(a), victim: named(v), square: sceneRef.current?.realName(v.f, v.r) ?? '' }),
    againstMe: (v) => t('chess.say.againstMe', { victim: named(v), square: sceneRef.current?.realName(v.f, v.r) ?? '' }),
    felled: (q, mine) => t(`chess.say.${q.type === 'amazon' ? 'amazon' : 'queen'}${mine ? 'Mine' : 'Theirs'}`), check: t('chess.say.check'),
    promoted: (p) => t('chess.say.promoted', { piece: named(p) }),
    landed: (p) => t('chess.say.landed', { piece: named(p) }), burned: (p) => t('chess.say.burned', { piece: named(p) }),
    slid: (p, square, v) => (v ? t('chess.say.slidKnock', { piece: named(p), square, victim: named(v) }) : t('chess.say.slid', { piece: named(p), square })),
    held: (p) => t('chess.say.held', { piece: named(p) }), freed: (p) => t('chess.say.freed', { piece: named(p) }),
    fog: t('chess.say.fog'), myFog: t('chess.say.myFog'), seal: t(view.ten ? 'chess.say.sealTen' : 'chess.say.seal'), mate: t('chess.end.stamp.checkmate'),
    event: (kind, how) => eventWords(t, kind, how), note: (play) => noteWords(t, view, play),
    end: (reason, winner, me, moves) => endWords(t, reason, winner, me, moves),
    moveSaid: (_color, san, isMine) => (isMine ? t('chess.say.youMoved', { san }) : t('chess.say.theyMoved', { san })),
  }

  // the scene and its controller live as long as the table
  useEffect(() => {
    const st = stage.current, cv = canvas.current, ov = overlay.current
    if (!st || !cv || !ov) return
    const scene = new ChessScene({
      stage: st, canvas: cv, overlay: ov,
      announce: (text) => { if (live.current) live.current.textContent = text },
      measure: () => {
        const base = st.getBoundingClientRect().top
        const chaos = chaosRef.current?.getBoundingClientRect().bottom ?? 0
        const corner = cornerRef.current?.getBoundingClientRect().bottom ?? 0
        const actions = actionsRef.current?.getBoundingClientRect().top ?? st.clientHeight
        return { topY: Math.max(chaos, corner) - base + 8, actTop: actions - base, oppH: oppRef.current?.offsetHeight || 34, meH: meRef.current?.offsetHeight || 34 }
      },
      pop: (text, isMine, color) => popNumber(isMine ? popMine.current : popTheirs.current, text, color, scene.st.reduced),
      laidOut: ({ bands: b, left, right, top, bottom }) => {
        const r = root.current?.style
        if (r) {
          r.setProperty('--b-left', left + 'px'); r.setProperty('--b-right', right + 'px')
          r.setProperty('--b-top', top + 'px'); r.setProperty('--b-bot', bottom + 'px'); r.setProperty('--b-w', right - left + 'px')
        }
        setBands(b)
        const list: KeySquare[] = []
        for (let rank = 7; rank >= 0; rank--) for (let file = 0; file < 8; file++) {
          const [x0, y0] = scene.pxOf(file, 0, rank + 1), [x1, y1] = scene.pxOf(file + 1, 0, rank)
          list.push({ f: file, r: rank, x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
        }
        setSquares(list)
      },
      dim: (level) => root.current?.style.setProperty('--hud-dim', level.toFixed(3)),
      tap: (sq) => ctlRef.current?.tap(sq),
      selected: (sq, dests) => setSelection(sq ? { sq: sq.join(':'), dests: new Set(dests.map((d) => d.join(':'))) } : null),
      drop: (p, sq) => ctlRef.current?.drop(p, sq),
    }, { reduced, phone, cards: view.ten && view.hand.next_deal !== null })
    const ctl = new TableController({
      scene, locale: i18n.language,
      words: new Proxy({} as Words, { get: (_, key) => (wordsRef.current as unknown as Record<string | symbol, unknown>)[key] }),
      send: (action) => sendRef.current?.(action),
      choosePromotion: (options) => new Promise((resolve) => setPromotion({ options, resolve })),
      staging: (busy) => useRewardStore.getState().setBusy(busy),
      choose: (square) => chooseRef.current(square),
      touched: setTouched,
      card: (play, standing) => { setStaged(standing ? [play] : []); if (!standing) setNews(play) },
    })
    sceneRef.current = scene
    ctlRef.current = ctl
    let cancelled = false
    const onResize = () => scene.layout()
    // no 3D table (no WebGL2, WebGL on the CPU, a failed bake) or the GPU dropped it (a phone putting
    // the tab away, a driver reset): the match goes on on the flat board, with the same data
    const toFlat = () => {
      if (cancelled) return
      window.removeEventListener('resize', onResize)
      ctl.dispose(); scene.dispose()
      sceneRef.current = null; ctlRef.current = null
      useRewardStore.getState().setBusy(false) // no scene of the end to wait for
      setStaged([])
      setFlat(true); setProgress(null)
    }
    // the first view reaches the controller through the effect below, once progress is null
    scene.start((k) => { if (!cancelled) setProgress(k) }, toFlat)
      .then(() => { if (!cancelled) setProgress(null) })
      .catch(toFlat)
    window.addEventListener('resize', onResize)
    cv?.addEventListener('webglcontextlost', toFlat)
    return () => {
      cancelled = true
      cv?.removeEventListener('webglcontextlost', toFlat)
      window.removeEventListener('resize', onResize)
      ctl.dispose()
      scene.dispose()
      sceneRef.current = null
      ctlRef.current = null
    }
    // the scene is made once per table; later changes reach it through the effects below
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const viewRef = useRef(view)
  viewRef.current = view
  const deadlineRef = useRef(deadline)
  deadlineRef.current = deadline
  useEffect(() => { if (progress === null && !flat) ctlRef.current?.apply(view, deadline) }, [view, deadline, progress, flat])
  useEffect(() => { ctlRef.current?.setPaused(pausedAt) }, [pausedAt])
  // a refusal from before this table opened (the store keeps the last error) is not this table's
  const firstRefusal = useRef(refused)
  useEffect(() => {
    if (!refused || refused === firstRefusal.current) return
    ctlRef.current?.release()
    showToast(t(`errors.${refused.code}`, { defaultValue: refused.message }))
  }, [refused]) // eslint-disable-line react-hooks/exhaustive-deps
  // back from a dropped connection: a move sent meanwhile may never have reached the server
  useEffect(() => { if (!reconnecting) ctlRef.current?.release() }, [reconnecting])
  // after the end, the book takes the review and the seed's check
  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || progress !== null) return
    const st = scene.st
    st.verified = view.phase === 'over' ? verified : null
    st.review = view.phase !== 'over' ? null : analysis ? {
      chances: analysis.chances,
      marks: analysis.marks,
      lines: reviewLines(analysis, t),
    } : 'pending'
    scene.drawInk()
  }, [analysis, verified, view.phase, progress, t])
  // the match ends while this table watches: the victory screen waits for the scene of the end
  // (before the browser paints, so it never flashes over the table)
  const phaseSeen = useRef(view.phase)
  useLayoutEffect(() => {
    if (view.phase === 'over' && phaseSeen.current === 'playing' && !flat && progress === null && ctlRef.current) useRewardStore.getState().setBusy(true)
    phaseSeen.current = view.phase
  }, [view.phase, flat, progress])
  useEffect(() => () => useRewardStore.getState().setBusy(false), [])
  useEffect(() => { sceneRef.current?.setReduced(reduced) }, [reduced])
  useEffect(() => { void sceneRef.current?.setPhone(phone) }, [phone])
  useEffect(() => { requestAnimationFrame(() => sceneRef.current?.layout()) }, [phone, sheet, d.over])
  // the phone's cartouche leaves room for the corner's buttons (Jogadas, the pause)
  useEffect(() => {
    const corner = cornerRef.current
    if (!corner || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      root.current?.style.setProperty('--corner-w', corner.offsetWidth + 'px')
      sceneRef.current?.layout()
    })
    ro.observe(corner)
    return () => ro.disconnect()
  }, [])

  // the clocks in the plates and the full-screen book, ten times a second: the scene's own count,
  // or (the flat board) the view's
  const flatRef = useRef(flat)
  flatRef.current = flat
  const pausedRef = useRef(pausedAt)
  pausedRef.current = pausedAt
  useEffect(() => {
    const tick = () => {
      const st = sceneRef.current?.st
      const now = flatRef.current || !st ? clocksNow(viewRef.current, deadlineRef.current, Date.now(), pausedRef.current) ?? { w: 0, b: 0 } : st.clock
      const w = fmtClock(now.w), b = fmtClock(now.b)
      // the table renders again only when a clock's text changes (once a second above 20 s)
      setClocks((prev) => (prev.w === w && prev.b === b ? prev : { w, b }))
    }
    tick()
    const id = window.setInterval(tick, 100)
    return () => window.clearInterval(id)
  }, [])

  // the chaos the book notes (the flat board's book and the screen readers'): version 10's, view after view
  const [bookLog, setBookLog] = useState<(BookEvent & { after: number })[]>([])
  const loggedView = useRef<TableView | null>(null)
  useEffect(() => {
    const prev = loggedView.current
    loggedView.current = view
    const evs = prev ? bookEvents(prev, view) : openingEvents(view)
    if (!evs.length) return
    const after = Math.max(0, bookMoves(view, i18n.language).rows.length - 1)
    setBookLog((log) => [...log, ...evs.map((e) => ({ ...e, after }))])
  }, [view, i18n.language])

  // the flat board: the plates sit around it as they sit around the 3D board
  useLayoutEffect(() => {
    if (!flat) return
    const place = () => {
      const board = root.current?.querySelector<HTMLElement>('.chess-flat'), box = root.current?.getBoundingClientRect()
      if (!board || !box) return
      const b = board.getBoundingClientRect(), r = root.current!.style
      r.setProperty('--b-left', b.left - box.left + 'px'); r.setProperty('--b-right', b.right - box.left + 'px')
      r.setProperty('--b-top', b.top - box.top + 'px'); r.setProperty('--b-bot', b.bottom - box.top + 'px'); r.setProperty('--b-w', b.width + 'px')
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [flat, phone])

  // a new card in my hand
  const handSize = view.you?.chaos_hand.length ?? 0
  const prevHand = useRef(handSize)
  useEffect(() => {
    if (handSize > prevHand.current && view.history.length > 0) {
      const card = view.you?.chaos_hand[handSize - 1]
      if (card) showToast(t('chess.hand.newCard', { card: cardWords(t, card).name }))
    }
    prevHand.current = handSize
  }, [handSize]) // eslint-disable-line react-hooks/exhaustive-deps
  const toastTimer = useRef(0)
  function showToast(text: string) {
    setToast(text)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 3200)
  }

  const send = (action: ActionPayload) => onAction?.(action)
  const legal = view.you?.legal ?? []
  const secondMove = legal.includes('end_turn')
  const playable = new Set(view.you?.playable_cards ?? [])
  const cardBlock = !d.myTurn ? t('chess.hand.notTurn') : t('chess.hand.blocked')
  const myColorWord = d.myColor === 'white' ? t('chess.white') : t('chess.black')
  const oppColorWord = d.oppColor === 'white' ? t('chess.white') : t('chess.black')
  const engine = d.clean ? t('chess.engineStockfish') : t('chess.engineChaos')
  const status = d.over ? (d.draw ? t('chess.draw') : d.iWon ? t('chess.won') : t('chess.lost'))
    : d.myTurn ? t('chess.yourTurn') : oppIsBot ? t('chess.botTurn') : t('chess.theirTurn')
  const active = d.active, pending = d.pending
  const chaosName = d.pure ? t('chess.chaos.pure') : active ? `${t(`events.${active.id}.name`)} · ${t('chess.chaos.turns', { count: active.remaining })}` : t('chess.chaos.none')
  const chaosDesc = d.pure ? t('chess.chaos.pureDesc') : active ? t(`events.${active.id}.desc`) : t('chess.chaos.noneDesc')
  const myClock = clocks[mine.color], oppClock = clocks[mine.color === 'w' ? 'b' : 'w']
  const opponentCards = view.seats[d.oppSeat]?.chaos_hand_size ?? 0
  const drawOffered = view.draw_offer !== null
  const offering = view.plays.length ? cardWords(t, view.plays.at(-1)!.id).name : '' // the card whose offers wait for me

  // the flat board asks for a promotion with the same sheet; a move sent waits for the server's answer
  const sendFlat = (from: string, to: string, promotion?: string) => {
    const v = viewRef.current
    const legal = (v.you?.moves ?? []).some((m) => m.from === from && m.to === to && (m.promotion ?? undefined) === promotion)
    if (!legal || pausedRef.current !== null) return // the table moved on while the sheet was open
    setFlatSent(v.history.length)
    sendRef.current?.({ kind: 'move', from, to, ...(promotion ? { promotion } : {}) })
  }
  const flatMove = useCallback((from: string, to: string) => {
    const options = (viewRef.current.you?.moves ?? []).filter((m) => m.from === from && m.to === to)
    const promos = options.map((m) => m.promotion).filter((p): p is string => Boolean(p))
    if (!promos.length) { sendFlat(from, to); return }
    setPromotion({ options: promos, resolve: (p) => { if (p) sendFlat(from, to, p) } })
  }, [])
  const tapSquare = useCallback((sq: [number, number]) => ctlRef.current?.tap(sq), [])
  const playCard = (index: number) => {
    if (!view.ten) {
      if (!playable.has(index)) { showToast(cardBlock); return }
      send({ kind: 'play_card', index })
      return
    }
    const block = view.you?.blocked[index], need = view.you?.needs[index]
    if (block) { showToast(t(`chess.why.${block}`, { card: cardWords(t, view.you!.chaos_hand[index]!).name })); return }
    if (answered === view) return
    setReading(null)
    if (need?.count) setPicking({ id: view.you!.chaos_hand[index]!, pick: openPick(need) })
    else answer({ kind: 'play_card', index })
  }
  /** What I send about cards goes once for each view: the server's next one frees the hand. */
  const answer = (action: ActionPayload) => {
    if (answered === view) return
    setAnswered(view)
    send(action)
  }
  const readCard = (id: string) => setReading((open) => (open === id ? null : id))
  // the rule stays open while its card is in my hand or on the table
  const readingAt = reading === null || d.over ? -1 : view.you?.chaos_hand.indexOf(reading) ?? -1
  const readable = reading !== null && !d.over && (readingAt >= 0 || view.cards.some((card) => card.id === reading))
  if (reading !== null && !readable) setReading(null)
  // the choice stays open while its card can be played
  const pickingAt = picking === null || d.over ? -1 : view.you?.chaos_hand.indexOf(picking.id) ?? -1
  if (picking !== null && !view.you?.needs[pickingAt]?.count) setPicking(null)
  const offers = d.over ? [] : view.you?.offers ?? []
  if (looking !== null && !offers.length) setLooking(null)
  const choosing = picking !== null || offers.length > 0
  const choice = useMemo<Choice | null>(
    () => (picking ? choiceOf(picking.pick, stagingFor(picking.id).ground) : view.phase === 'playing' && view.you?.offers.length ? choiceOfOffers(view.you.offers, looking) : null),
    [picking, view, looking],
  )
  const choose = (square: string) => {
    if (picking) {
      const pick = toggle(picking.pick, square), { chosen, count } = pick
      if (pick === picking.pick) {
        SFX.thud(0)
        if (pick.options.includes(square)) showToast(t('chess.choose.full'))
        return
      }
      const put = chosen.includes(square)
      if (put) SFX.tick(chosen.length); else SFX.lift()
      if (live.current) live.current.textContent = t(put ? 'chess.choose.said' : 'chess.choose.taken', { square, n: chosen.length, count })
      setPicking({ ...picking, pick })
      return
    }
    const index = offers.findIndex((offer) => offer.square === square)
    if (index < 0) SFX.thud(0); else look(index)
  }
  const look = (index: number) => { SFX.sparkle(); setLooking(index) }
  const chooseRef = useRef(choose)
  chooseRef.current = choose
  const chooseSquare = useCallback((square: string) => chooseRef.current(square), [])
  const confirmPick = () => {
    if (!picking) return
    setPicking(null)
    answer({ kind: 'play_card', index: pickingAt, squares: [...picking.pick.chosen] })
  }
  useEffect(() => { if (progress === null && !flat) ctlRef.current?.choose(choice) }, [choice, progress, flat])
  useEffect(() => { ctlRef.current?.hold(answered === view) }, [answered, view])

  // the flat board has no scene to tell the cards played: they stand here, view after view
  const playsSeen = useRef(view.plays.length)
  useEffect(() => {
    const fresh = view.plays.slice(playsSeen.current)
    playsSeen.current = view.plays.length
    if (!flatRef.current || !fresh.length) return
    setStaged((before) => [...before, ...fresh.filter((play) => play.seat === d.oppSeat)])
    const mine = fresh.filter((play) => play.seat === d.mySeat).at(-1)
    if (mine) setNews(mine)
  }, [view]) // eslint-disable-line react-hooks/exhaustive-deps
  const [standing] = staged
  const nextStaged = useCallback(() => {
    if (!flatRef.current) { ctlRef.current?.skip(); return }
    setStaged(([told, ...rest]) => { if (told) setNews(told); return rest })
  }, [])
  useEffect(() => {
    if (!standing || !flat) return
    const id = window.setTimeout(nextStaged, STAGE_SECONDS * 1000)
    return () => window.clearTimeout(id)
  }, [standing, flat, nextStaged])
  useEffect(() => {
    if (!news) return
    const id = window.setTimeout(() => setNews(null), 3200)
    return () => window.clearTimeout(id)
  }, [news])

  useEffect(() => {
    if (!touched) return
    const id = window.setTimeout(() => setTouched(null), 3200)
    return () => window.clearTimeout(id)
  }, [touched])

  /** What the cartouche says before the chaos on the table: what is asked of me, the changed piece I touched, or
   * the card just played. */
  const notice = ((): { name: string; line: string } | null => {
    const event = (id: string, part: string) => `events.${baseOf(id)}.${part}`
    if (d.over) return null
    if (picking) return { name: cardWords(t, picking.id).name, line: t(event(picking.id, 'ask'), { count: picking.pick.count }) }
    if (offers.length) return { name: offering, line: t('chess.offers.ask') }
    const changed = touched ? changedPiece(view, touched) : null
    if (changed) return { name: capital(t(`chess.kind.${changed.kind}`)), line: capital(t('chess.back', { piece: t(`chess.kind.${changed.back}`), count: changed.turns })) }
    const told = standing ?? news
    if (told && told.seat !== null) {
      const { name, line } = cardWords(t, told.id)
      return { name: t('chess.hand.played', { who: told.seat === d.mySeat ? t('chess.you') : oppName, card: name }), line }
    }
    if (secondMove) return { name: t('chess.second.name'), line: t('chess.second.line') }
    const saver = view.you?.saving ? view.you.chaos_hand.find((_, i) => view.you!.blocked[i] === null) : undefined
    if (saver) {
      return {
        name: t(event(saver, 'save.name'), { defaultValue: t('chess.saving.name') }),
        line: t(event(saver, 'save.line'), { defaultValue: t('chess.saving.line', { card: cardWords(t, saver).name }) }),
      }
    }
    return null
  })()
  const resign = () => {
    if (!armed) {
      setArmed(true)
      if (live.current) live.current.textContent = t('chess.actions.resignConfirm')
      window.setTimeout(() => setArmed(false), 3000)
      return
    }
    setArmed(false)
    send({ kind: 'resign' })
  }

  const blocked = paused || sheet || promotion !== null
  const closeSheet = useCallback(() => setSheet(false), [])
  const reviewOf = view.phase === 'over' ? analysis : null, seedOf = view.phase === 'over' ? verified : null
  const notes = useMemo(
    () => (view.ten ? chaosNotes(view).map(({ play, after }) => ({ after, ...noteWords(t, view, play) })) : bookLog.map(({ kind, how, after }) => ({ after, text: eventWords(t, kind, how) }))),
    [view, bookLog, t],
  )
  const book = (className: string) => <BookText view={view} events={notes} analysis={reviewOf} verified={seedOf} className={className} />

  return (
    <div ref={root} className="chess-table" data-phone={phone ? '' : undefined} data-ten={view.ten ? '' : undefined} data-flat={flat ? '' : undefined} role="region" aria-label={t('chess.board')}>
      <div ref={stage} className="chess-stage">
        <canvas ref={canvas} aria-hidden hidden={flat} />
        <div ref={overlay} className="chess-overlay" aria-hidden />
        {book(flat && !phone ? 'chess-book-text chess-flat-book' : 'sr-only')}

        {/* what plays; it stands still under the pause's veil and behind a sheet */}
        <div className="chess-play" inert={blocked}>
        {flat && <FlatBoard view={view} onMove={flatMove} disabled={paused || flatSent !== null || answered === view} choice={choice} onChoose={chooseSquare} onTouch={setTouched} />}
        {!flat && <KeySquares squares={squares} view={view} selection={selection} choice={choice} onTap={tapSquare} />}

        <div ref={chaosRef} className={`chess-hud chess-chaos-wrap${toast ? ' news' : ''}`}>
          {view.ten && <Cartouche view={view} notice={notice} onOpen={readCard} />}
          {!view.ten && (
            <div className="chess-chaos" data-state={active ? 'on' : 'off'} role="status">
              <div className="chess-chaos-name">{chaosName}</div>
              <div className="chess-chaos-desc">{chaosDesc}</div>
            </div>
          )}
          {!view.ten && !d.pure && (
            <div className="chess-next">
              {t('chess.chaos.next')} <b>{pending ? t(`events.${pending.id}.name`) : t('chess.chaos.nothing')}</b>
            </div>
          )}
          {reconnecting
            ? <div className="chess-toast" role="status">{t('room.reconnecting')}</div>
            : toast && <div className="chess-toast" role="status">{toast}</div>}
        </div>

        <div ref={oppRef} className={`chess-hud chess-plate chess-opp${!d.myTurn && !d.over ? ' on' : ''}${oppIsBot && !d.myTurn && !d.over ? ' thinking' : ''}`}
          style={phone && bands ? { top: bands.oppTop } : undefined}>
          <span className="who">{oppName}</span>
          <span className="what">{oppIsBot ? (phone ? `${oppColorWord} · ${engine}` : `${oppColorWord} · ${t('chess.level', { level: t(`chess.levels.${botLevel}`) })} · ${engine}`) : oppColorWord}</span>
          {opponentCards > 0 && (
            <span className="chess-backs" role="img" aria-label={t('chess.hand.theirs', { count: opponentCards })}>
              {Array.from({ length: opponentCards }, (_, i) => <i key={i} />)}
            </span>
          )}
          <Marks view={view} seat={d.oppSeat} onOpen={readCard} />
          <span className="think" aria-hidden>{t('chess.thinking')}</span>
          <span className="adv">{d.advantage < 0 ? '+' + -d.advantage : ''}<span ref={popTheirs} className="chess-pop-host" /></span>
          <span className="chess-ph-clock">{view.clock ? oppClock : '—'}</span>
        </div>

        <div className="chess-hud chess-bottom">
          <div ref={meRef} className={`chess-plate chess-me${d.myTurn ? ' on' : ''}`} style={phone && bands ? { top: bands.meTop, bottom: 'auto' } : undefined}>
            <span className="who">{t('chess.you')}</span>
            <span className="what">{myColorWord}</span>
            <span className="status">{status}</span>
            {d.mySeat !== null && <Marks view={view} seat={d.mySeat} onOpen={readCard} />}
            <span className="adv">{d.advantage > 0 ? '+' + d.advantage : ''}</span>
            <span ref={popMine} className="chess-pop-host" />
            <span className="chess-ph-clock">{view.clock ? myClock : '—'}</span>
          </div>
          <div ref={actionsRef} className="chess-actions" data-cards={view.ten && !d.over && !choosing && !secondMove ? view.you?.chaos_hand.length : undefined}>
            {view.ten && !d.over && <Hand view={view} upright={phone || low} hidden={choosing || secondMove} reading={reading} onOpen={readCard} onPlay={playCard} />}
            {picking && (
              <Pickbar name={cardWords(t, picking.id).name} pick={picking.pick} view={view} onConfirm={confirmPick} onCancel={() => setPicking(null)} />
            )}
            {!picking && offers.length > 0 && (
              <Offers offers={offers} looking={looking} clock={view.clock ? myClock : null} onLook={look}
                onConfirm={() => { if (looking !== null) answer({ kind: 'choose', index: looking }) }} />
            )}
            {secondMove && <button type="button" className="chess-btn primary" data-act="end-turn" onClick={() => answer({ kind: 'end_turn' })}>{t('chess.second.end')}</button>}
            {!view.ten && !d.over && (view.you?.chaos_hand.length ?? 0) > 0 && (
              <div className="chess-hand" role="group" aria-label={t('chess.hand.label')}>
                {view.you!.chaos_hand.map((card, i) => (
                  <div key={i} className={`chess-card${playable.has(i) ? '' : ' idle'}`}>
                    <span className="card-name">{t(`events.${card}.name`)}</span>
                    <button type="button" className="chess-btn" aria-disabled={!playable.has(i)} onClick={() => playCard(i)}
                      aria-label={t('chess.actions.playCard', { card: t(`events.${card}.name`) })}>
                      <span className="long">{t('chess.actions.play')}</span><span className="short">{t(`events.${card}.name`)}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
            {!d.over && !choosing && !secondMove && legal.includes('takeback') && (
              <button type="button" className="chess-btn" data-act="takeback" aria-label={t('chess.actions.takeback')} onClick={() => send({ kind: 'takeback' })}>
                <span className="long">{t('chess.actions.takeback')}</span><span className="short">{t('chess.actions.takebackShort')}</span>
              </button>
            )}
            {!d.over && !choosing && legal.includes('accept_draw') && (
              <button type="button" className="chess-btn primary" aria-label={t('chess.actions.acceptDraw')} onClick={() => send({ kind: 'accept_draw' })}>
                <span className="long">{t('chess.actions.acceptDraw')}</span><span className="short">{t('chess.actions.acceptDrawShort')}</span>
              </button>
            )}
            {!d.over && !choosing && legal.includes('offer_draw') && (
              <button type="button" className="chess-btn" data-act="draw" aria-label={t('chess.actions.offerDraw')} onClick={() => send({ kind: 'offer_draw' })}>
                <span className="long">{t('chess.actions.offerDraw')}</span><span className="short">{t('chess.actions.offerDrawShort')}</span>
              </button>
            )}
            {!d.over && !choosing && drawOffered && view.draw_offer === d.mySeat && <span className="chess-btn" aria-disabled>{t('chess.actions.drawOffered')}</span>}
            {!d.over && !choosing && legal.includes('resign') && (
              <button type="button" className="chess-btn danger" data-act="resign" data-armed={armed} onClick={resign}>{t('chess.actions.resign')}</button>
            )}
            {d.over && onRematch && <button type="button" className="chess-btn primary" onClick={onRematch}>{t('chess.actions.rematch')}</button>}
            {d.over && onLobby && <button type="button" className="chess-btn" onClick={onLobby}>{t('chess.actions.lobby')}</button>}
          </div>
        </div>

        {readable && !blocked && (
          <RulePanel id={reading!} index={readingAt} view={view} onPlay={playCard} onClose={() => setReading(null)} />
        )}
        {standing && (
          <StageCard key={`${standing.id}:${standing.ply}`} id={standing.id} who={oppName} onSkip={nextStaged}
            from={() => (oppRef.current?.querySelector('.chess-backs') ?? oppRef.current)?.getBoundingClientRect()} />
        )}

        <div ref={cornerRef} className="chess-corner">
          <button type="button" className="chess-btn chess-jogadas" aria-haspopup="dialog" onClick={() => setSheet(true)}>{t('chess.actions.jogadas')}</button>
          {toolbar}
        </div>
        </div>

        {sheet && (
          <BookSheet scene={flat ? null : sceneRef.current} onClose={closeSheet} myClock={myClock} oppClock={oppClock} oppName={oppName}>
            {book('chess-book-text')}
          </BookSheet>
        )}
        {promotion && (
          <PromotionSheet options={promotion.options} color={mine.color} sprites={sceneRef.current?.st.spr}
            onPick={(p) => { promotion.resolve(p); setPromotion(null) }} />
        )}
        {progress !== null && (
          <div className="chess-loading" role="status">
            <h2>{t('app.name')}</h2>
            <p>{t('chess.loading')}</p>
            <div className="chess-load-track"><div className="chess-load-bar" style={{ transform: `scaleX(${progress})` }} /></div>
          </div>
        )}
        {veil}
      </div>
      <p ref={live} className="sr-only" aria-live="polite" />
    </div>
  )
}

function popNumber(host: HTMLElement | null, text: string, color: string | undefined, reduced: boolean): void {
  if (!host) return
  const s = document.createElement('span')
  s.className = 'chess-pop'; s.textContent = text
  if (color) s.style.color = color
  host.appendChild(s)
  if (reduced) { window.setTimeout(() => s.remove(), 900); return }
  s.animate([{ transform: 'translateY(10px) scale(.4)', opacity: 0 }, { transform: 'translateY(-34px) scale(1.25)', opacity: 1, offset: 0.3 },
    { transform: 'translateY(-34px) scale(1.25)', opacity: 1, offset: 0.68 }, { transform: 'translateY(-60px) scale(1.25)', opacity: 0 }], { duration: 1100, easing: 'ease-out' })
    .finished.then(() => s.remove(), () => s.remove())
}
