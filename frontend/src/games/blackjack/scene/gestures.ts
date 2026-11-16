/** The casino's signals on the 21's table (spec §5.5, decision 7; the mockup's `onDown`, `onMove` and
 * `onUp`): two quick taps on the felt ask for a card, a sideways swipe over my hand stands, and my pile
 * dragged off the circle doubles, or splits when let go on my pair. Each one counts only while the
 * decision is mine and only for what the server lets me do (`legal`): the table never decides a rule.
 * The tray's chips and the undo drag while bets are open are the key targets' (BlackjackEngineTable). */

import { sound } from '../../kit/audio'
import type { BlackjackScene } from './BlackjackScene'

export type SignalKind = 'hit' | 'stand' | 'double' | 'split'

export interface GestureOptions {
  /** What the server lets me do now; empty while the decision is not mine. */
  legal(): readonly string[]
  act(kind: SignalKind): void
  /** The words over my finger while my pile is dragged (null: none), at a point of the stage in CSS px. */
  label(text: string | null, x: number, y: number): void
}

/** The mockup's thresholds, in CSS px and ms: a tap, a pair of taps, a swipe, a drag. */
const TAP_MS = 320, TAP_PX = 14
const PAIR_MS = 340, PAIR_PX = 44
const SWIPE_X = 55, SWIPE_Y = 45
const DRAG_PX = 40
/** The height my pile rides at under the finger. */
const LIFT = 0.1

/** A finger on the canvas: where and when it went down, and whether Pedir was open then. */
interface Press { x0: number; y0: number; t0: number; open: boolean }
interface Drag { kind: 'swipe' | 'stake'; id: number; x0: number; y0: number }

/** Listens for the signals on the canvas (the moves and the lifts on the window, where a finger may
 * end off the canvas); the function it returns stops listening and lets go of a drag under way. */
export function attachGestures(canvas: HTMLCanvasElement, scene: BlackjackScene, o: GestureOptions): () => void {
  const presses = new Map<number, Press>()
  let drag: Drag | null = null
  let lastTap: { x: number; y: number; t: number } | null = null
  const may = (k: SignalKind) => o.legal().includes(k)
  const xy = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  /** What the pile let go here would do; null when neither is legal any more. */
  const stakeWords = (x: number, y: number, start: boolean): string | null => {
    const w = scene.words.drag, split = may('split'), double = may('double')
    if (start && split && double) return w.either
    if (split && (!double || scene.overMyHand(x, y))) return w.split
    return double ? w.double : null
  }
  /** My hand's bet rises under the finger, or (null) goes. */
  const hold = (at: [number, number] | null) => {
    const t = scene.table
    if (!t) return
    if (at === null) { t.offer = 0; scene.world.dragChips = null; return }
    const turn = t.model.turn
    t.offer = t.model.seats[0]?.hands[turn?.place === 0 ? turn.hand : 0]?.bet ?? 0
    scene.world.dragChips = scene.renderer.toWorld(at[0], at[1], LIFT)
  }
  const letGo = () => {
    if (drag?.kind === 'stake') { hold(null); o.label(null, drag.x0, drag.y0) }
    drag = null
  }

  const onDown = (e: PointerEvent) => {
    const [x, y] = xy(e)
    presses.set(e.pointerId, { x0: x, y0: y, t0: performance.now(), open: may('hit') })
    if (drag) return
    if ((may('double') || may('split')) && scene.overCircle(x, y)) {
      drag = { kind: 'stake', id: e.pointerId, x0: x, y0: y }
      hold([x, y])
      o.label(stakeWords(x, y, true), x, y)
    } else if (may('stand') && scene.overMyHand(x, y)) drag = { kind: 'swipe', id: e.pointerId, x0: x, y0: y }
  }

  const onMove = (e: PointerEvent) => {
    const d = drag
    if (!d || e.pointerId !== d.id) return
    const [x, y] = xy(e)
    if (d.kind === 'stake') {
      const text = stakeWords(x, y, false)
      if (text === null) { letGo(); return } // my decision ended under the finger
      hold([x, y])
      o.label(text, x, y)
    } else if (Math.abs(x - d.x0) > SWIPE_X && Math.abs(y - d.y0) < SWIPE_Y) {
      drag = null
      if (may('stand')) { sound('whoosh', 0.25, 800, 2600, 0.1); o.act('stand') }
    }
  }

  const onUp = (e: PointerEvent) => {
    const p = presses.get(e.pointerId)
    presses.delete(e.pointerId)
    const d = drag?.id === e.pointerId ? drag : null
    const [x, y] = xy(e)
    const cancelled = e.type === 'pointercancel'
    if (d?.kind === 'stake') {
      letGo()
      if (cancelled || Math.hypot(x - d.x0, y - d.y0) <= DRAG_PX) return
      if (may('split') && (!may('double') || scene.overMyHand(x, y))) o.act('split')
      else if (may('double')) o.act('double')
      return
    }
    if (d) drag = null
    if (cancelled || !p) return
    // two quick taps on the felt: another card (a tap made while Pedir was shut starts no pair)
    const now = performance.now()
    if (Math.hypot(x - p.x0, y - p.y0) >= TAP_PX || now - p.t0 >= TAP_MS) return
    if (!p.open) { lastTap = null; return }
    if (lastTap && now - lastTap.t < PAIR_MS && Math.hypot(x - lastTap.x, y - lastTap.y) < PAIR_PX) {
      lastTap = null
      if (may('hit')) { sound('knock', 2); o.act('hit') }
    } else lastTap = { x, y, t: now }
  }

  canvas.addEventListener('pointerdown', onDown)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
  return () => {
    canvas.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    letGo()
  }
}
