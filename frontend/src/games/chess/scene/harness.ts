/** Test harness for the chess table without WebGL: a scene with stand-in sprites, a controller fed
 * the server's own views (fixtures/, written by backend/scripts/chess_view_fixtures.py),
 * and a way to play every animation to its end at once. */

import gsap from 'gsap'
import { vi } from 'vitest'
import type { ActionPayload, ChessView } from '../../../net/protocol'
import cards from '../fixtures/cards.json'
import duels from '../fixtures/duels.json'
import views from '../fixtures/views.json'
import type { BakeType } from '../render/bake'
import type { Sprite } from '../render/Renderer'
import { ChessScene, type SceneHud } from './Scene'
import { CELLS, KIND_TYPE, type Color, type ModelType, type PieceType } from './state'
import { TableController, type Words } from './sync'

export type Scenario = keyof typeof views
export const SCENARIOS = views as unknown as Record<Scenario, { seat: number; views: ChessView[] }>
/** Matches with the chaos cards. */
export type CardScenario = keyof typeof cards
export const CARD_SCENARIOS = cards as unknown as Record<CardScenario, { seat: number; views: ChessView[] }>
/** A run's fights. */
export type Duel = keyof typeof duels
export const DUELS = duels as unknown as Record<Duel, { seat: number; views: ChessView[] }>

/** A tiny opaque sprite: enough for the glass to break along it. */
function sprite(type: BakeType, pose: 'stand' | 'lie'): Sprite {
  const w = 12, h = 16
  const t0 = new Uint8Array(w * h * 4).map((_, i) => (i % 4 === 3 ? 255 : 128))
  return { type, pose, scale: 10, elev: 46, w, h, ax: w / 2, ay: h, t0, t1: new Uint8Array(w * h * 4), t2: null }
}

export const WORDS: Words = {
  capture: () => 'capture', againstMe: () => 'against me', felled: (q, mine) => (mine ? (q.type === 'amazon' ? 'Amazona!' : 'Dama!') : 'queen lost'), check: 'Xeque',
  promoted: () => 'promoted', landed: () => 'landed', burned: () => 'burned', slid: () => 'slid', held: () => 'held', freed: () => 'freed',
  fog: 'fog', myFog: 'my fog', seal: 'seal', mate: 'Xeque-mate',
  note: ({ seat, id }) => ({ text: id, who: String(seat) }),
  end: (reason, winner, me) => ({ stamp: `stamp:${reason}`, why: `${reason}:${winner === null ? 'draw' : winner === me ? 'won' : 'lost'}` }),
  moveSaid: (_c, san) => san,
}

function makeHud() {
  const stage = document.createElement('div')
  const canvas = document.createElement('canvas')
  const overlay = document.createElement('div')
  stage.append(canvas, overlay)
  document.body.append(stage)
  return {
    stage, canvas, overlay,
    announce: vi.fn(), measure: vi.fn(() => null), pop: vi.fn(), laidOut: vi.fn(), dim: vi.fn(),
    tap: vi.fn(), drop: vi.fn(), selected: vi.fn(),
  }
}

export interface Table {
  scene: ChessScene
  ctl: TableController
  hud: ReturnType<typeof makeHud>
  sent: ActionPayload[]
  staging: boolean[]
  /** The squares tapped while something was chosen. */
  chosen: string[]
  /** The pieces tapped that moved nothing. */
  touched: string[]
  /** The cards told, each with whether it stood before me. */
  cards: [string, boolean][]
  told: ((id: string, standing: boolean) => void) | null
  promotion: { options: string[]; answer: string | null }
  /** Plays every animation in flight to its end (and the timers they set). */
  settle(): void
  feed(views: (ChessView | ChessView)[], each?: () => void): void
}

export function makeTable(opts: { reduced?: boolean; clock?: boolean } = {}): Table {
  const hud = makeHud()
  const scene = new ChessScene(hud as unknown as SceneHud, { reduced: opts.reduced ?? false, phone: false, clock: opts.clock })
  for (const t of Object.keys(CELLS) as ModelType[]) for (const pose of ['stand', 'lie'] as const) scene.st.spr[t + ':' + pose] = sprite(t, pose)
  // Hit-stop and slow motion change GSAP's global time scale; with every animation forced to its end
  // at once, that rewinds what is forced. Tests keep real time.
  scene.hitStop = () => undefined
  scene.slowMo = (v) => { scene.st.slow = v }
  const sent: ActionPayload[] = []
  const staging: boolean[] = []
  const chosen: string[] = []
  const touched: string[] = []
  const cards: Table['cards'] = []
  const promotion = { options: [] as string[], answer: 'q' as string | null }
  const ctl = new TableController({
    scene, words: WORDS, locale: 'pt-BR',
    send: (a) => sent.push(a),
    choosePromotion: (options) => { promotion.options = options; return Promise.resolve(promotion.answer) },
    staging: (b) => staging.push(b),
    choose: (square) => chosen.push(square),
    touched: (square) => touched.push(square),
    card: (play, standing) => { cards.push([play.id, standing]); table.told?.(play.id, standing) },
  })
  const settle = () => {
    for (let i = 0; i < 400; i++) {
      vi.runOnlyPendingTimers()
      const kids = gsap.globalTimeline.getChildren(false, true, true)
      if (!kids.length) break
      for (const k of kids) k.progress(1)
    }
    vi.runOnlyPendingTimers()
  }
  const table: Table = {
    scene, ctl, hud, sent, staging, chosen, touched, cards, told: null, promotion, settle,
    feed(views, each) {
      for (const v of views) { ctl.apply(v, null); settle(); each?.() }
    },
  }
  return table
}

/** The pieces standing on the board as the view's board names them, by drawn square. */
export function boardOf(view: ChessView, me: Color): Map<string, { type: PieceType; color: Color }> {
  const out = new Map<string, { type: PieceType; color: Color }>()
  for (let i = 0; i < 64; i++) {
    const ch = view.board[i]!
    if (ch === '.') continue
    const f = i % 8, r = 7 - Math.floor(i / 8)
    const [df, dr] = me === 'b' ? [7 - f, 7 - r] : [f, r]
    out.set(df + ':' + dr, { type: KIND_TYPE[ch.toLowerCase()]!, color: ch === ch.toUpperCase() ? 'w' : 'b' })
  }
  return out
}

export function piecesOf(scene: ChessScene): Map<string, { type: PieceType; color: Color }> {
  const out = new Map<string, { type: PieceType; color: Color }>()
  for (const p of scene.st.pieces) if (p.state === 'board') out.set(p.f + ':' + p.r, { type: p.type, color: p.color })
  return out
}
