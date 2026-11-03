import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionPayload, PokerView } from '../../../net/protocol'
import { attachGestures, type GestureWords } from './gestures'
import { makeTable, SCENARIOS, type ScenarioName, type Table } from './harness'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  gsap.globalTimeline.clear()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

const WORDS: GestureWords = {
  drag: 'drag to the felt',
  raiseTo: (a) => `raise to ${a}`,
  bet: (a) => `bet ${a}`,
  dropToFold: 'drop to fold',
  checkIsFree: 'check is free',
  payFirst: (a) => `pay ${a}`,
}

/** A table on my decision, with the stage, the canvas and my balance in the page, and the gestures on. */
async function onMyTurn(name: ScenarioName, index: number, o: { enabled?: () => boolean } = {}) {
  const t = makeTable()
  const view = SCENARIOS[name].views[index]!
  await t.feed(SCENARIOS[name].views.slice(0, index + 1))
  const stage = document.createElement('div'), canvas = document.createElement('canvas'), balance = document.createElement('span')
  stage.append(canvas, balance)
  document.body.append(stage)
  const sent: ActionPayload[] = [], toasts: string[] = [], labels: (string | null)[] = []
  const detach = attachGestures({
    stage, canvas, balance: () => balance, scene: t.scene, view: () => view,
    enabled: o.enabled ?? (() => t.ctl.myDecision), send: (a) => sent.push(a), words: WORDS,
    label: (text) => labels.push(text), toast: (text) => toasts.push(text), format: (n) => String(n),
  })
  return { t, view, stage, canvas, balance, sent, toasts, labels, detach }
}

function pointer(el: Element, type: string, x: number, y: number): void {
  const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true })
  Object.defineProperty(e, 'pointerId', { value: 1 })
  el.dispatchEvent(e)
}
/** Where one of my cards stands on screen. */
function myCardAt(t: Table, view: PokerView, k = 0): [number, number] {
  const c = t.scene.world.cards.get(`s${view.you!.seat}:${k}`)!
  return t.scene.renderer.toScreen(c.p[0], c.p[1], c.p[2])
}
const scale = (t: Table) => t.scene.renderer.camera.scale

describe('table gestures', () => {
  it('a drag up from my balance raises to the size it shows, in small blinds', async () => {
    const { t, view, balance, sent, labels } = await onMyTurn('fold_to_me', 0)
    const y0 = 800, d = 2.0 // world units up the table
    pointer(balance, 'pointerdown', 300, y0)
    pointer(window as unknown as Element, 'pointermove', 300, y0 - d * scale(t))
    expect(t.scene.world.dragChips).not.toBeNull() // the chips follow the finger
    const { min, max } = view.you!.raise
    const u = (d - 0.4) / 3.2
    const to = Math.round((min + (max - min) * u * u) / view.blinds.small) * view.blinds.small
    expect(labels.at(-1)).toBe(`raise to ${to}`)
    pointer(window as unknown as Element, 'pointerup', 300, y0 - d * scale(t))
    expect(sent).toEqual([{ kind: 'raise', amount: to }])
    expect(to % view.blinds.small).toBe(0)
    expect(t.scene.world.dragChips).toBeNull()
    expect(labels.at(-1)).toBeNull()
    // all the way up: all in, as the plates send it
    pointer(balance, 'pointerdown', 300, y0)
    pointer(window as unknown as Element, 'pointerup', 300, y0 - 5 * scale(t))
    pointer(balance, 'pointerdown', 300, y0)
    pointer(window as unknown as Element, 'pointermove', 300, y0 - 5 * scale(t))
    pointer(window as unknown as Element, 'pointerup', 300, y0 - 5 * scale(t))
    expect(sent.at(-1)).toEqual({ kind: 'all_in' })
  })

  it('a short drag does nothing', async () => {
    const { t, balance, sent, labels } = await onMyTurn('fold_to_me', 0)
    pointer(balance, 'pointerdown', 300, 800)
    pointer(window as unknown as Element, 'pointermove', 300, 800 - 0.5 * scale(t))
    expect(labels.at(-1)).toBe('drag to the felt')
    pointer(window as unknown as Element, 'pointerup', 300, 800 - 0.5 * scale(t))
    expect(sent).toEqual([])
  })

  it('throwing my cards to the middle folds when there is something to pay', async () => {
    const { t, view, canvas, sent, labels } = await onMyTurn('fold_to_me', 0)
    const [x, y] = myCardAt(t, view)
    const card = t.scene.world.cards.get(`s${view.you!.seat}:0`)!
    const home = card.p[1]
    pointer(canvas, 'pointerdown', x, y)
    await vi.advanceTimersByTimeAsync(300)
    for (const k of gsap.globalTimeline.getChildren()) k.progress(1)
    expect(card.p[1]).toBeCloseTo(home + 0.12, 5) // held: my cards lift toward the lamp
    expect(card.bend).toBeGreaterThan(0)
    pointer(window as unknown as Element, 'pointermove', x, y - 1.6 * scale(t))
    expect(labels.at(-1)).toBe('drop to fold')
    pointer(window as unknown as Element, 'pointerup', x, y - 1.6 * scale(t))
    expect(sent).toEqual([{ kind: 'fold' }])
  })

  it('throwing them with nothing to pay says passing is free and puts them back', async () => {
    const { t, view, canvas, sent, toasts } = await onMyTurn('inverted_hand', 6)
    const card = t.scene.world.cards.get(`s${view.you!.seat}:0`)!
    const home = [...card.p]
    const [x, y] = myCardAt(t, view)
    pointer(canvas, 'pointerdown', x, y)
    pointer(window as unknown as Element, 'pointermove', x, y - 1.6 * scale(t))
    pointer(window as unknown as Element, 'pointerup', x, y - 1.6 * scale(t))
    expect(sent).toEqual([])
    expect(toasts).toEqual(['check is free'])
    for (let i = 0; i < 3; i++) for (const k of gsap.globalTimeline.getChildren()) k.progress(1)
    card.p.forEach((v, i) => expect(v).toBeCloseTo(home[i]!, 5))
    expect(card.bend).toBe(0)
  })

  it('a double tap on the felt checks, or says what to pay', async () => {
    const free = await onMyTurn('inverted_hand', 6)
    pointer(free.canvas, 'pointerdown', 700, 300)
    pointer(free.canvas, 'pointerup', 700, 300)
    pointer(free.canvas, 'pointerdown', 702, 302)
    expect(free.sent).toEqual([{ kind: 'check' }])
    free.detach()
    const owe = await onMyTurn('fold_to_me', 0)
    pointer(owe.canvas, 'pointerdown', 700, 300)
    pointer(owe.canvas, 'pointerup', 700, 300)
    pointer(owe.canvas, 'pointerdown', 700, 300)
    expect(owe.sent).toEqual([])
    expect(owe.toasts).toEqual(['pay 20'])
  })

  it('no gesture acts off my turn, while paused or while a choice is open', async () => {
    const { t, view, canvas, balance, sent, toasts } = await onMyTurn('fold_to_me', 0, { enabled: () => false })
    pointer(balance, 'pointerdown', 300, 800)
    pointer(window as unknown as Element, 'pointermove', 300, 800 - 2 * scale(t))
    pointer(window as unknown as Element, 'pointerup', 300, 800 - 2 * scale(t))
    const [x, y] = myCardAt(t, view)
    pointer(canvas, 'pointerdown', x, y)
    pointer(window as unknown as Element, 'pointermove', x, y - 1.6 * scale(t))
    pointer(window as unknown as Element, 'pointerup', x, y - 1.6 * scale(t))
    pointer(canvas, 'pointerdown', 700, 300)
    pointer(canvas, 'pointerdown', 700, 300)
    expect(sent).toEqual([])
    expect(toasts).toEqual([])
    expect(t.scene.world.dragChips).toBeNull()
  })

  it('no raise gesture when raising is not legal', async () => {
    const { t, balance, sent, labels } = await onMyTurn('knockout_doubled', 1) // fold or call only
    pointer(balance, 'pointerdown', 300, 800)
    pointer(window as unknown as Element, 'pointermove', 300, 800 - 2 * scale(t))
    pointer(window as unknown as Element, 'pointerup', 300, 800 - 2 * scale(t))
    expect(sent).toEqual([])
    expect(labels).toEqual([])
    expect(t.scene.world.dragChips).toBeNull()
  })
})
