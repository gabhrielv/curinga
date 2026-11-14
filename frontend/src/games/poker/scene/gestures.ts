/** The table's gestures (spec F2 §7.4), from the approved mockup's onDown, onMove and onUp:
 *   - drag my chips (the balance plaque: my pile is the HUD's balance) up onto the felt to raise; the
 *     further up, the bigger the raise, in small blinds;
 *   - throw my cards up to the middle to fold;
 *   - double tap the felt to check;
 *   - hold my cards and they lift toward the lamp.
 * A gesture acts only on my decision, with its action legal, nothing paused and no panel open
 * (`enabled`); what it sends is what the plates would send. Distances are in world units: screen
 * pixels over the camera's scale. */

import gsap from 'gsap'
import type { ActionPayload, PokerActionKind, PokerView } from '../../../net/protocol'
import { sample } from '../../kit/audio'
import { clamp, lerp, Q, type Quat, type Vec3 } from '../../kit/render/math'
import type { PokerScene } from './PokerScene'
import type { CardObj } from '../../kit/scene/world'

/** What the gestures say, in the player's language. */
export interface GestureWords {
  /** Under the finger while the chips are not yet far enough up. */
  drag: string
  raiseTo(amount: string): string
  bet(amount: string): string
  dropToFold: string
  /** My cards thrown with nothing to pay. */
  checkIsFree: string
  /** A double tap with something to pay. */
  payFirst(amount: string): string
}

export interface GestureOptions {
  /** The table's stage: the canvas and the HUD over it. */
  stage: HTMLElement
  canvas: HTMLCanvasElement
  /** My balance plaque (it mounts with the HUD). */
  balance: () => HTMLElement | null
  scene: PokerScene
  view: () => PokerView | null
  /** My decision, nothing paused, no panel open. */
  enabled: () => boolean
  send: (action: ActionPayload) => void
  words: GestureWords
  /** The word that follows the finger (null hides it), at stage px. */
  label: (text: string | null, x?: number, y?: number) => void
  toast: (text: string) => void
  format: (n: number) => string
}

const DOUBLE_TAP_MS = 320

type Held = { c: CardObj; p: Vec3; q: Quat }
type Drag = { kind: 'chips'; y0: number; to: number; armed: boolean } | { kind: 'cards'; x0: number; y0: number; armed: boolean; cards: Held[] }

/** Puts the gestures on the table; returns what takes them off. */
export function attachGestures(o: GestureOptions): () => void {
  let drag: Drag | null = null
  let lastTap = -Infinity
  const local = (e: MouseEvent): [number, number] => { const r = o.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  const scale = () => o.scene.renderer.camera.scale
  const you = () => o.view()?.you ?? null
  const legal = (kind: PokerActionKind) => o.enabled() && (you()?.legal.includes(kind) ?? false)
  const myCards = () => {
    const y = you()
    return y ? [...o.scene.world.cards.values()].filter((c) => c.vis && c.key.startsWith(`s${y.seat}:`)) : []
  }
  const onMyCards = (x: number, y: number) => myCards().some((c) => {
    const [cx, cy] = o.scene.renderer.toScreen(c.p[0], c.p[1], c.p[2]), r = 0.5 * c.s * scale()
    return Math.abs(x - cx) < r * 0.75 && Math.abs(y - cy) < r * 0.95
  })
  const capture = (e: PointerEvent) => { try { (e.target as Element).setPointerCapture?.(e.pointerId) } catch { /* not every target takes it */ } }

  const onDown = (e: PointerEvent) => {
    const target = e.target as Node
    const [x, y] = local(e)
    // my chips: the drag starts on my balance
    if (o.balance()?.contains(target)) {
      const me = you()
      if (!me || !(legal('raise') || legal('all_in'))) return
      drag = { kind: 'chips', y0: y, to: me.raise.min, armed: false }
      capture(e)
      sample('chips-handle', 0.5)
      return
    }
    if (target !== o.canvas) return
    // my cards: held, they lift toward the lamp (on any turn); thrown up on mine, a fold
    if (onMyCards(x, y)) {
      const cards = myCards().map((c) => ({ c, p: [...c.p] as Vec3, q: [...c.q] as Quat }))
      drag = { kind: 'cards', x0: x, y0: y, armed: false, cards }
      capture(e)
      for (const h of cards) {
        gsap.to(h.c, { bend: 0.55, duration: 0.2 })
        gsap.to(h.c.p, { 1: h.p[1] + 0.12, duration: 0.2 })
      }
      return
    }
    // two taps on the felt check
    const now = performance.now()
    if (now - lastTap < DOUBLE_TAP_MS && o.enabled()) {
      lastTap = -Infinity
      const me = you()
      if (me && me.to_call <= 0 && legal('check')) o.send({ kind: 'check' })
      else if (me && me.to_call > 0) o.toast(o.words.payFirst(o.format(me.to_call)))
      return
    }
    lastTap = now
  }

  const onMove = (e: PointerEvent) => {
    if (!drag) return
    const [x, y] = local(e)
    if (drag.kind === 'chips') {
      const me = you(), view = o.view()
      if (!me || !view) return
      // the further up the table, the bigger the raise
      const d = Math.max(0, (drag.y0 - y) / scale())
      const u = clamp((d - 0.4) / 3.2, 0, 1)
      const step = Math.max(1, view.blinds.small)
      drag.to = clamp(Math.round(lerp(me.raise.min, me.raise.max, u * u) / step) * step, me.raise.min, me.raise.max)
      drag.armed = d > 0.6
      const amount = o.format(drag.to)
      o.label(drag.armed ? (view.current_bet === 0 ? o.words.bet(amount) : o.words.raiseTo(amount)) : o.words.drag, x, y - 40)
      o.scene.world.dragChips = o.scene.renderer.toWorld(x, y, 0.05)
      return
    }
    const dy = (drag.y0 - y) / scale(), dx = (x - drag.x0) / scale()
    for (const h of drag.cards) {
      gsap.killTweensOf(h.c.p)
      h.c.p = [h.p[0] + dx * 0.6, h.p[1] + 0.12 + Math.max(0, dy) * 0.1, h.p[2] + Math.max(0, dy) * 0.6]
      h.c.q = Q.mul(Q.axis(1, 0, 0, -0.25), h.q)
    }
    drag.armed = dy > 1.4 && o.enabled()
    o.label(drag.armed ? o.words.dropToFold : null, x, y - 40)
  }

  const onUp = () => {
    const d = drag
    if (!d) return
    drag = null
    o.label(null)
    o.scene.world.dragChips = null
    if (d.kind === 'chips') {
      const me = you()
      if (d.armed && me && o.enabled()) o.send(d.to >= me.raise.max && legal('all_in') ? { kind: 'all_in' } : { kind: 'raise', amount: d.to })
      return
    }
    const me = you()
    const fold = d.armed && o.enabled() && me !== null && me.to_call > 0 && legal('fold')
    if (d.armed && o.enabled() && !fold) o.toast(o.words.checkIsFree)
    for (const h of d.cards) {
      gsap.killTweensOf(h.c, 'bend')
      gsap.to(h.c, { bend: 0, duration: 0.25 })
      if (fold) continue // the table tosses them away when the fold comes back from the server
      const from = [...h.c.p] as Vec3, fromQ = [...h.c.q] as Quat, st = { u: 0 }
      gsap.to(st, { u: 1, duration: 0.3, ease: 'power2.out', onUpdate: () => {
        h.c.p = [lerp(from[0], h.p[0], st.u), lerp(from[1], h.p[1], st.u), lerp(from[2], h.p[2], st.u)]
        h.c.q = Q.slerp(fromQ, h.q, st.u)
      } })
    }
    if (fold) o.send({ kind: 'fold' })
  }

  o.stage.addEventListener('pointerdown', onDown)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
  return () => {
    o.stage.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
  }
}
