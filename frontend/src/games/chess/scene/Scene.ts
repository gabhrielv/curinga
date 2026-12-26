/* The chess table as a real-time scene, carried over from the approved mockup
   (.superpowers/brainstorm/xadrez-motor/scene.js): the camera and the lamp, the pieces and what
   they leave on the table, particles, glass, the score book and the clock, and the frame the
   renderer draws. The server's views drive it (see sync.ts); it never decides a rule. */

import gsap from 'gsap'
import { SFX } from '../audio'
import { noteBy } from '../book'
import { bakeAll, type BakeJob, type BakeType } from '../render/bake'
import { camera, DESK_ELEV, PHONE_DEPTH, PHONE_ELEV, setElevation, TABLE } from '../render/camera'
import { Renderer, type Blob, type Frame, type Draw, type Ring, type Shadow, type Sprite, type SpriteDraw, type Vec3 } from '../render/Renderer'
import { stepChoice } from './choosing'
import { fracture } from './fracture'
import { redrawCracks } from './matter'
import {
  BOOK_AT, CELLS, CLOCK_AT, createState, FILES, GOLD, GROUND, H_TYPE, ORDER,
  type Bands, type Body, type Color, type FractureLine, type Lying, type ModelType, type ParticleInit, type PieceType, type SceneState, type ScenePiece, type Particle,
} from './state'

export interface SceneHud {
  /** The element the table fills (its size is the canvas's). */
  stage: HTMLElement
  canvas: HTMLCanvasElement
  /** Scene-owned DOM over the canvas: stamps, the counters on captured pieces, the burn seal. */
  overlay: HTMLElement
  /** A line for screen readers. */
  announce(text: string): void
  /** The phone's bands, measured on the real screen (CSS px from the stage's top). */
  measure(): { topY: number; actTop: number; oppH: number; meH: number } | null
  /** "+N" over my plate (mine) or the other side's. */
  pop(text: string, mine: boolean, color?: string): void
  /** The board's edges on screen and the phone's plate bands, after every layout. */
  laidOut(info: { bands: Bands | null; left: number; right: number; top: number; bottom: number }): void
  /** How dark the room is (the HUD dims with it during the mate). */
  dim(level: number): void
  /** A tap on a drawn square (or null, off the board): the controller decides what it means. */
  tap(square: [number, number] | null): void
  /** A piece dragged and dropped on a drawn square. */
  drop(piece: ScenePiece, square: [number, number] | null): void
  /** The selected piece and its legal destinations changed (for the squares' accessible names). */
  selected(square: [number, number] | null, dests: [number, number][]): void
}

const rnd = (a = 0, b = 1) => a + Math.random() * (b - a)
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
// a place on a timeline some seconds before its current end, never before zero: GSAP skips a call
// placed at a negative time, and with reduced motion a move is short enough to fall there
export const back = (tl: gsap.core.Timeline, s: number) => Math.max(0, tl.duration() - s)

const STAND_TYPES: PieceType[] = ['pawn', 'rook', 'knight', 'bishop', 'queen', 'king']
/** What only the chaos cards bring: baked for a match that has them. */
const CARD_MODELS: BakeType[] = ['chancellor', 'archbishop', 'amazon', 'wall', 'armorF', 'armorB']
/** They are baked once the table is open, so nobody waits for them. Until they are there (a second or two) a
 * piece shows as the one it resembles, and what a card builds has only its floor. */
const STAND_IN: Partial<Record<ModelType, PieceType>> = { chancellor: 'rook', archbishop: 'bishop', amazon: 'queen' }
/** The table is already moving while they bake: they leave it most of the processor. */
const LATE_WORKERS = 2
/** The most squares of terrain the board's shader draws. */
const TERRAIN_MOST = 20
/** The grounds that move by themselves. */
const ALIVE = new Set<number>([GROUND.lava, GROUND.lavaNext, GROUND.iceNext])

/** What stands under the board on a desktop, in CSS px: my plate, and the row of my chaos cards (lower on
 * a low window, as cards.css draws them). */
export const roomBelow = (height: number, cards: boolean): number => (!cards ? 128 : height <= 760 ? 146 : 168)

/** What stands around the board: the phone's table has room for none of it (its clocks are in the plates, its
 * book opens full screen from "Jogadas"), and a match with no clock has no use for one. */
export const furniture = (phone: boolean, clock: boolean): BakeType[] => (phone ? [] : clock ? ['book', 'clock', 'button'] : ['book'])

export class ChessScene {
  readonly st: SceneState
  readonly hud: SceneHud
  r: Renderer | null = null
  /** My army stands at the bottom; for Black the board turns half a turn. */
  me: Color = 'w'
  private pid = 0
  private aff = [1, 0, 0, 1, 0, 0]
  private raf = 0
  private lastT = 0
  private fpsAcc = 0
  private fpsN = 0
  private slowSecs = 0
  private ambT = 0
  private lavaT = 0
  private disposed = false
  /** Stops the bake in flight when the table goes (StrictMode's first mount, leaving mid-bake). */
  private readonly baking = new AbortController()
  private readonly timers = new Set<number>()
  private readonly ink = document.createElement('canvas')
  private readonly disp = document.createElement('canvas')
  private readonly glyphs = document.createElement('canvas')
  private readonly shadowCv = document.createElement('canvas')
  private inkTex: WebGLTexture | null = null
  private dispTex: WebGLTexture | null = null
  private glyphTex: WebGLTexture | null = null
  private shadowTex: WebGLTexture | null = null
  private faceKey = ''
  private readonly mults: HTMLElement
  readonly stamps: HTMLElement
  readonly seal: HTMLElement
  private drag: { p: ScenePiece; X: number; Y: number; moved: boolean; wasSel: boolean } | null = null
  /** The pieces a tap may pick up (mine, when it is my turn and the table is still). */
  pickable: (p: ScenePiece) => boolean = () => false

  private readonly cards: boolean
  private readonly clocked: boolean

  /** `cards`: the match has chaos cards. Mine stand in a row under my plate, where the board leaves them
   * room, and the models they bring are baked with the pieces. `clock`: somebody's time runs. */
  constructor(hud: SceneHud, opts: { reduced: boolean; phone: boolean; cards?: boolean; clock?: boolean }) {
    this.hud = hud
    this.cards = opts.cards ?? false
    this.clocked = opts.clock ?? true
    this.st = createState(opts.reduced, opts.phone)
    this.ink.width = 1600; this.ink.height = 2406
    this.disp.width = 1024; this.disp.height = 256
    this.glyphs.width = 1024; this.glyphs.height = 2048
    this.shadowCv.width = 256; this.shadowCv.height = 256
    this.mults = el('div', 'chess-mults'); this.stamps = el('div', 'chess-stamps')
    this.seal = el('div', 'chess-seal'); this.seal.hidden = true
    hud.overlay.append(this.mults, this.stamps, this.seal)
  }

  get opp(): Color { return this.me === 'w' ? 'b' : 'w' }
  /** A drawn square <-> a real one (file 0 = a, rank 0 = 1); its own inverse. */
  V(f: number, r: number): [number, number] { return this.me === 'b' ? [7 - f, 7 - r] : [f, r] }
  realName(f: number, r: number): string { const [a, b] = this.V(f, r); return FILES[a]! + (b + 1) }
  /** "e4" -> drawn square. */
  drawn(name: string): [number, number] { return this.V(FILES.indexOf(name[0]!), Number(name[1]) - 1) }

  /* ---------------------------------------------------------------- start and stop */
  /** Bakes the sprites (progress 0..1), uploads the textures and starts the frame loop. Throws when
   * the browser has no WebGL2: the table then falls back to the flat board, as it does when `onBroken` tells it
   * that a model baked later has failed. */
  async start(onProgress?: (k: number) => void, onBroken?: () => void): Promise<void> {
    this.broken = onBroken
    this.r = new Renderer(this.hud.canvas)
    await Promise.all([
      document.fonts.load('64px Limelight'), document.fonts.load('700 44px "Josefin Sans"'), document.fonts.load('600 30px "Josefin Sans"'),
    ]).catch(() => undefined)
    const elev = this.st.phone ? PHONE_ELEV : DESK_ELEV
    await this.ensureSprites(elev, onProgress)
    if (this.disposed) return
    this.st.spr = this.st.sprBy[elev]!
    this.st.fr = this.st.phone ? 0.14 : 0.62
    this.drawGlyphs(); this.drawShadowTex(); this.drawInk(); this.faceKey = ''; this.drawClockFace()
    this.glyphTex = this.r.texCanvas(this.glyphs); this.inkTex = this.r.texCanvas(this.ink)
    this.dispTex = this.r.texCanvas(this.disp); this.shadowTex = this.r.texCanvas(this.shadowCv)
    this.layout()
    this.bindInput()
    this.lastT = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  dispose(): void {
    this.disposed = true
    this.baking.abort()
    cancelAnimationFrame(this.raf)
    for (const id of this.timers) window.clearTimeout(id)
    this.timers.clear()
    const st = this.st
    // one target at a time: given an array of plain objects, killTweensOf kills nothing
    for (const o of [st.post, st.cam, st.lamp, st.fog, st.buttons, st.post.fl, st.cere, st.ck, st, st.hue, st.crown, ...st.pieces, ...st.pieces.map((p) => p.armor), ...st.props, ...st.lying, ...st.terrain, ...st.piles]) gsap.killTweensOf(o)
    this.mults.remove(); this.stamps.remove(); this.seal.remove()
    this.slowMo(1)
    this.unbindInput()
    this.r?.dispose()
    this.r = null
  }

  /** A piece drawn off its square (dropped there, then the move did not happen) slides home. */
  putBack(p: ScenePiece): void {
    if (Math.abs(p.x - (p.f + 0.5)) < 1e-3 && Math.abs(p.z - (p.r + 0.5)) < 1e-3) return
    gsap.to(p, { x: p.f + 0.5, z: p.r + 0.5, y: 0, duration: this.st.reduced ? 0 : 0.25, ease: 'power2.out' })
  }

  /** A delay the scene owns: it never fires once the table is gone. */
  later(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => { this.timers.delete(id); if (!this.disposed) fn() }, ms)
    this.timers.add(id)
  }

  setReduced(reduced: boolean): void { this.st.reduced = reduced }

  async setPhone(phone: boolean): Promise<void> {
    if (phone === this.st.phone || !this.r) return
    this.st.phone = phone
    const elev = phone ? PHONE_ELEV : DESK_ELEV
    await this.ensureSprites(elev)
    this.layout()
    redrawCracks(this)
  }

  /** Re-draws the coordinates in the order this side reads them (after the orientation is set). */
  orient(me: Color): void {
    this.me = me
    this.drawGlyphs()
    if (this.r && this.glyphTex) this.r.updateCanvasTex(this.glyphTex, this.glyphs)
    this.st.lamp.lean = 3.5
  }

  /* ---------------------------------------------------------------- sprites */
  // texels per board unit: a piece gets about twice the pixels it covers on this screen, so thin
  // rims stay smooth lines; the table objects keep a lower density (they are large and soft)
  private bakeScale(): { piece: number; obj: number } {
    const W = window.innerWidth, H = window.innerHeight
    const dpr = Math.min(window.devicePixelRatio || 1, this.st.phone ? 4 : 2)
    const S = this.st.phone ? (Math.min(W, 390) - 8) / 8.28 : Math.min((W - 48) / 19.4, (H - 60 - 288) / 7.2)
    const step = (k: number) => clamp(Math.ceil((S * dpr * k) / 20) * 20, 180, 300)
    return { piece: step(2), obj: Math.round(step(1.1) * 0.95) }
  }

  private broken: (() => void) | undefined
  private async ensureSprites(elev: number, onProgress?: (k: number) => void): Promise<void> {
    const st = this.st
    if (st.sprBy[elev]) { st.spr = st.sprBy[elev]!; return }
    const { piece: sc, obj } = this.bakeScale()
    const jobs: BakeJob[] = [
      ...furniture(elev === PHONE_ELEV, this.clocked).map((t): BakeJob => ({ type: t, pose: 'stand', scale: t === 'button' ? sc : obj, elev })),
      ...STAND_TYPES.map((t): BakeJob => ({ type: t, pose: 'stand', scale: sc, elev })),
      ...STAND_TYPES.map((t): BakeJob => ({ type: t, pose: 'lie', scale: Math.round(sc * 0.67), elev })),
    ]
    const baked = await bakeAll(jobs, onProgress, this.baking.signal)
    const r = this.r
    if (!r || this.disposed) return
    const set: Record<string, Sprite> = {}
    for (const [k, s] of Object.entries(baked)) set[k] = r.addSprite(s)
    st.sprBy[elev] = set
    st.spr = set
    if (!this.cards) return
    void bakeAll([
      ...CARD_MODELS.map((t): BakeJob => ({ type: t, pose: 'stand', scale: sc, elev })),
      { type: 'amazon', pose: 'lie', scale: Math.round(sc * 0.67), elev },
    ], undefined, this.baking.signal, LATE_WORKERS).then((late) => {
      if (this.disposed) return
      this.addModels(set, Object.fromEntries(Object.entries(late).map(([k, s]) => [k, r.addSprite(s)])))
    }).catch(() => { if (!this.disposed) this.broken?.() })
  }

  /** The cards' models join a camera's sprites; what they should already have cracked is cracked. */
  addModels(set: Record<string, Sprite>, late: Record<string, Sprite>): void {
    Object.assign(set, late)
    if (set === this.st.spr) redrawCracks(this)
  }

  private spriteOf(type: ModelType, pose: Body['pose']): Sprite | undefined {
    const { spr } = this.st, like = STAND_IN[type]
    return spr[type + ':' + pose] ?? (like && spr[like + ':' + pose])
  }
  /** What a body is drawn with (none while its model is still baking). */
  bodySprite(p: Body): Sprite | undefined { return this.spriteOf(p.type, p.pose) }
  pieceSprite(p: ScenePiece): Sprite {
    const { look } = this.st, looked = look && p.state === 'board' && look.f === p.f && look.r === p.r
    return this.spriteOf(looked ? look.type : p.type, p.pose)!
  }

  /* ---------------------------------------------------------------- layout and camera */
  layout(): void {
    const st = this.st, stage = this.hud.stage
    const W = stage.clientWidth, H = stage.clientHeight
    if (!W || !H || !this.r) return
    st.fr = st.phone ? 0.14 : 0.62
    const PK = st.phone ? 0.97 : 0.9
    const elev = st.phone ? PHONE_ELEV : DESK_ELEV
    st.elev = elev; setElevation(elev)
    if (st.sprBy[elev]) st.spr = st.sprBy[elev]!
    // the scene's height in board units: the tallest head over rank 8 down to the frame's front edge
    const spanOf = (): [number, number] => [3.5 * camera.SE + 1.72 * camera.CE * PK, -(4 + st.fr) * camera.SE + TABLE * camera.CE]
    let [vTop, vBot] = spanOf()
    let S: number, ox: number, oy: number
    st.bands = null
    const m = st.phone ? this.hud.measure() : null
    if (!st.phone || !m) {
      const top = 160, bottom = roomBelow(H, this.cards)
      // the table spans from the book (x -5.7) to the clock and the captured pieces (x 13.1)
      S = Math.min((W - 48) / 19.4, (H - top - bottom) / (vTop - vBot))
      ox = W / 2 + 0.3 * S
      oy = top + vTop * S
    } else {
      // each thing in its own band and nothing over the board; the board takes the height left
      const { topY, actTop, oppH, meH } = m
      const cap = 32, gap = 6
      const bands = oppH + gap + cap + gap + gap + cap + gap + meH + gap, room = actTop - topY - bands
      // the width comes first: the whole frame with a 4 px margin; spare height deepens the board
      S = (W - 8) / (8 + 2 * st.fr)
      const deep = 7.5 + st.fr, rest = camera.CE * (1.72 * PK - TABLE)
      setElevation(elev, clamp((room / S - rest) / deep / camera.SR, 1, PHONE_DEPTH))
      ;[vTop, vBot] = spanOf()
      const span = vTop - vBot
      S = Math.max(10, Math.min(S, room / span)) // a short screen shrinks the board only at plain depth
      const boardH = span * S, slack = Math.max(0, actTop - topY - bands - boardH)
      const oppTop = topY + slack * 0.45, boardTop = oppTop + oppH + gap + cap + gap
      ox = W / 2; oy = boardTop + vTop * S
      st.bands = { oppTop, capOpp: boardTop - gap - cap / 2, capMe: boardTop + boardH + gap + cap / 2, meTop: boardTop + boardH + gap + cap + gap }
    }
    st.layout = { W, H, S, ox, oy, vTop, vBot }
    st.cam.fx = ox; st.cam.fy = oy
    // render at the screen's own density, never less (a 3x phone drawn at 2x shows its pixels)
    const dpr = Math.min(window.devicePixelRatio || 1, st.phone ? 4 : 2)
    st.dpr = dpr
    const cv = this.hud.canvas
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr)
    cv.style.width = W + 'px'; cv.style.height = H + 'px'
    this.r.resize(cv.width, cv.height)
    this.layoutLying()
    this.aff = this.camAffine()
    const left = this.pxOf(-st.fr, 0, 0)[0], right = this.pxOf(8 + st.fr, 0, 0)[0]
    const top = this.pxOf(0, 0, 8 + st.fr)[1], bottom = this.pxOf(0, TABLE, -st.fr)[1]
    this.hud.laidOut({ bands: st.bands, left, right, top, bottom })
  }

  /** Board-plane units -> CSS px, with zoom, roll and shake around a focus. */
  private camAffine(): number[] {
    const st = this.st, L = st.layout, c = st.cam
    if (!L) return [1, 0, 0, 1, 0, 0]
    const t = performance.now() / 1000
    const k = st.reduced ? 0 : st.trauma * st.trauma
    const sx = k * 14 * (Math.sin(t * 41.3) * 0.6 + Math.sin(t * 67.1) * 0.4)
    const sy = k * 10 * (Math.sin(t * 37.7 + 1.3) * 0.6 + Math.sin(t * 59.9) * 0.4)
    const roll = c.roll + k * 0.012 * Math.sin(t * 29.3)
    const z = c.zoom, cr = Math.cos(roll), sr = Math.sin(roll)
    const a0 = L.S, d0 = -L.S, e0 = L.ox, f0 = L.oy
    const a = z * cr * a0, b = z * sr * a0, cc = -z * sr * d0, d = z * cr * d0
    const e = c.fx + z * (cr * (e0 - c.fx) - sr * (f0 - c.fy)) + sx
    const f = c.fy + z * (sr * (e0 - c.fx) + cr * (f0 - c.fy)) + sy
    return [a, b, cc, d, e, f]
  }
  uvOf(x: number, y: number, z: number): [number, number] { return [x - 4, (z - 4) * camera.SE + y * camera.CE] }
  pxOf(x: number, y: number, z: number): [number, number] {
    const [u, v] = this.uvOf(x, y, z), A = this.aff
    return [A[0]! * u + A[2]! * v + A[4]!, A[1]! * u + A[3]! * v + A[5]!]
  }
  pxToBoard(X: number, Y: number): [number, number] {
    const A = this.aff, det = A[0]! * A[3]! - A[1]! * A[2]!
    const u = (A[3]! * (X - A[4]!) - A[2]! * (Y - A[5]!)) / det, v = (-A[1]! * (X - A[4]!) + A[0]! * (Y - A[5]!)) / det
    return [u + 4, v / camera.SE + 4]
  }
  private matrices(): { cam: Float32Array; inv: Float32Array } {
    const A = this.camAffine(); this.aff = A
    const k = this.st.dpr
    const cam = new Float32Array([A[0]! * k, A[1]! * k, 0, A[2]! * k, A[3]! * k, 0, A[4]! * k, A[5]! * k, 1])
    const a = cam[0]!, b = cam[1]!, c = cam[3]!, d = cam[4]!, e = cam[6]!, f = cam[7]!, det = a * d - b * c
    const inv = new Float32Array([d / det, -b / det, 0, -c / det, a / det, 0, (c * f - d * e) / det, (b * e - a * f) / det, 1])
    return { cam, inv }
  }

  /* ---------------------------------------------------------------- the lamp */
  lampPos(): Vec3 {
    const L = this.st.lamp, t = this.st.time
    let x = L.x, z = L.lean // the light leans one rank toward whoever plays
    if (!this.st.reduced) { x += Math.sin((t * 2 * Math.PI) / 9) * 0.55 + Math.sin((t * 2 * Math.PI) / 4.2) * 0.12; z += Math.sin((t * 2 * Math.PI) / 6.5) * 0.35 }
    return [x, L.y, z]
  }
  private lightFor(x: number, y: number, z: number, lamp: Vec3): Vec3 {
    let lx = lamp[0] - x, ly = lamp[1] - y, lz = lamp[2] - z
    const l = Math.hypot(lx, ly, lz); lx /= l; ly /= l; lz /= l
    return [lx, ly * camera.CE + lz * camera.SR, ly * camera.SR - lz * camera.CE] // the camera's own angle
  }

  /* ---------------------------------------------------------------- pieces on the board */
  makePiece(type: PieceType, color: Color, f: number, r: number): ScenePiece {
    return {
      id: ++this.pid, type, color, f, r, x: f + 0.5, z: r + 0.5, y: 0, alpha: 1, vis: 1, burn: 0, gray: 0, lift: 0, dust: 0, frost: 0, frozen: false,
      tintCol: [1, 1, 1], tintA: 0, rot: 0, sx: 1, sy: 1, dx: 0, dim: 0, state: 'board', pose: 'stand', temp: null, armor: null,
    }
  }
  at(f: number, r: number): ScenePiece | undefined {
    return this.st.pieces.find((p) => p.state === 'board' && p.f === f && p.r === r)
  }
  kingOf(c: Color): ScenePiece | undefined {
    return this.st.pieces.find((q) => q.type === 'king' && q.color === c && q.state === 'board')
  }
  pieceScale(): number { return this.st.phone ? 0.97 : 0.9 }

  /* ---------------------------------------------------------------- captured pieces on the table */
  // one of each kind lies on the table and a counter says how many
  private trayPos(color: Color, slot: number): [number, number] {
    const st = this.st
    // what I took (the other side's pieces) lies nearer me
    if (!st.phone) return color === this.opp ? [9.40 + slot * 0.86, 1.30] : [9.40 + slot * 0.86, 2.50]
    const L = st.layout
    if (!L || !st.bands) return [0.5 + slot * 0.9, -3.4]
    // the phone: what the other side took in the band above the board, mine below it
    const y = color === this.opp ? st.bands.capMe : st.bands.capOpp
    const z = 4 + ((L.oy - y) / L.S - TABLE * camera.CE) / camera.SE
    return [0.6 + slot * (0.86 + 30 / L.S), z]
  }
  layoutLying(): void {
    for (const c of ['w', 'b'] as Color[]) {
      const list = this.st.lying.filter((l) => l.color === c).sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type))
      list.forEach((l, i) => { const [x, z] = this.trayPos(c, i); l.x = x; l.z = z })
    }
  }
  addLying(type: PieceType, color: Color, instant: boolean): Lying {
    let g = this.st.lying.find((l) => l.color === color && l.type === type)
    if (!g) {
      g = { type, color, x: 0, z: 0, y: TABLE, alpha: 0, mint: false, rot: 0, count: 0, pending: 0, bump: 0 }
      this.st.lying.push(g)
      this.layoutLying()
    }
    if (instant) { g.count++; g.alpha = 1 } else g.pending++
    return g
  }
  /** A captured piece reaches its group on the table. */
  arrive(g: Lying, mint = false): void {
    g.pending = Math.max(0, g.pending - 1)
    g.count++
    if (mint) g.mint = true
    if (this.st.reduced) { g.alpha = 1; return }
    if (g.alpha < 1) gsap.to(g, { alpha: 1, duration: 0.45, ease: 'power2.out' })
    gsap.fromTo(g, { bump: 1 }, { bump: 0, duration: 0.5, ease: 'power2.out' })
  }
  materialize(l: Lying, mint = false, quiet = false): void {
    this.arrive(l, mint)
    if (this.st.reduced || quiet) return
    this.glint(l.x, TABLE + 0.25, l.z, 0.22, 0.55, mint ? [0.6, 3, 2.4] : [3, 2.6, 1.8])
    SFX.sparkle()
  }

  /* ---------------------------------------------------------------- particles and screen effects */
  spawn(o: ParticleInit): void {
    if (this.st.reduced) return
    if (this.st.parts.length > 3600) this.st.parts.shift()
    this.st.parts.push({
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, life: 1, age: 0, size: 0.05, size1: null,
      col: [1, 1, 1, 1], kind: 0, rot: 0, spin: 0, streak: 0, floor: null, seed: Math.random(), ...o,
    })
  }
  burst(x: number, y: number, z: number, n: number, o: ParticleInit | ((i: number) => ParticleInit)): void {
    for (let i = 0; i < n; i++) this.spawn(typeof o === 'function' ? o(i) : { ...o, x, y, z })
  }
  private stepParts(dt: number): void {
    const P = this.st.parts
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i]!
      p.age += dt
      if (p.age >= p.life) { P.splice(i, 1); continue }
      p.vy -= p.g * dt
      const dr = Math.exp(-p.drag * dt); p.vx *= dr; p.vy *= dr; p.vz *= dr
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt
      if (p.floor !== null && p.y < p.floor) { p.y = p.floor; p.vy = -p.vy * 0.3; p.vx *= 0.6; p.vz *= 0.6; p.spin *= 0.5 }
    }
  }
  private packParts(out: Float32Array, overlay: boolean): number {
    let n = 0
    for (const p of this.st.parts) {
      if (n >= 3900) break
      if (Boolean(p.overlay) !== overlay) continue
      const t = p.age / p.life
      let a = p.col[3] * (p.fade === 'in-out' ? Math.sin(Math.PI * t) : (1 - t))
      if (p.fade === 'late') a = p.col[3] * (t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4)
      if (p.fade === 'flicker') a = p.col[3] * (1 - t) * (0.6 + 0.4 * Math.sin(p.age * 40 + p.seed * 20))
      const size = p.size1 == null ? p.size : p.size + (p.size1 - p.size) * t
      const [u, v] = this.uvOf(p.x, p.y, p.z)
      let sx = 0, sy = 0
      if (p.streak) { sx = p.vx * p.streak; sy = (p.vz * camera.SE + p.vy * camera.CE) * p.streak }
      const o = n * 12
      out[o] = u; out[o + 1] = v; out[o + 2] = size; out[o + 3] = p.rot
      out[o + 4] = p.col[0]; out[o + 5] = p.col[1]; out[o + 6] = p.col[2]; out[o + 7] = a
      out[o + 8] = p.kind; out[o + 9] = sx; out[o + 10] = sy; out[o + 11] = p.seed
      n++
    }
    return n
  }
  dust(x: number, z: number, n = 12, ground = 0, col: Vec3 = [0.62, 0.55, 0.42]): void {
    this.burst(x, ground + 0.02, z, n, () => {
      const a = rnd(0, Math.PI * 2), s = rnd(0.5, 1.3)
      return { x: x + Math.cos(a) * 0.2, y: ground + 0.03, z: z + Math.sin(a) * 0.2, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: rnd(0.1, 0.5),
        drag: 4.5, g: 0.6, life: rnd(0.5, 0.9), size: rnd(0.05, 0.09), size1: rnd(0.16, 0.26), col: [...col, 0.42], kind: 0 }
    })
  }
  sparks(x: number, y: number, z: number, n = 18, col: Vec3 = GOLD, speed = 3, life = 0.6): void {
    this.burst(x, y, z, n, () => {
      const a = rnd(0, Math.PI * 2), e = rnd(-0.2, 1.1), s = rnd(0.5, 1) * speed
      return { x, y, z, vx: Math.cos(a) * s * Math.cos(e), vz: Math.sin(a) * s * Math.cos(e) * 0.7, vy: Math.sin(e) * s + 0.6, g: 5.5, drag: 1.2,
        life: rnd(0.4, 1) * life, size: rnd(0.012, 0.024), col: [col[0] * 3, col[1] * 3, col[2] * 3, 1], kind: 1, streak: 0.045, floor: 0 }
    })
  }
  glint(x: number, y: number, z: number, size = 0.16, life = 0.5, col: Vec3 = [3, 2.8, 2.4]): void {
    this.spawn({ x, y, z, life, size, col: [...col, 1], kind: 3, fade: 'in-out', spin: rnd(-0.5, 0.5) })
  }
  ring(x: number, z: number, r1 = 1.4, col: Vec3 = [1.4, 1.1, 0.6], dur = 0.5, ground = 0): void {
    const o = { x, z, ground, r: 0.2, a: 1, col }
    this.st.rings.push(o)
    gsap.to(o, { r: r1, a: 0, duration: dur, ease: 'power2.out', onComplete: () => { this.st.rings.splice(this.st.rings.indexOf(o), 1) } })
  }
  shock(x: number, y: number, z: number, strength = 0.9, dur = 0.7, maxR = 520): void {
    if (this.st.reduced) return
    const [X, Y] = this.pxOf(x, y, z)
    const w = { x: X, y: Y, r: 0, s: strength }
    this.st.waves.push(w)
    gsap.to(w, { r: maxR, s: 0, duration: dur, ease: 'power2.out', onComplete: () => { const i = this.st.waves.indexOf(w); if (i >= 0) this.st.waves.splice(i, 1) } })
  }
  shake(amount: number): void { if (!this.st.reduced) this.st.trauma = Math.min(1, this.st.trauma + amount) }
  flash(a = 0.5, col: Vec3 = [1, 0.95, 0.85], dur = 0.35): void {
    if (this.st.reduced) return
    const F = this.st.post.fl; F.r = col[0]; F.g = col[1]; F.b = col[2]; F.a = a; F.decay = a / dur // decays in real time
  }
  hitStop(ms = 70): void {
    if (this.st.reduced) return
    gsap.globalTimeline.timeScale(0.02); this.st.ts = 0.02
    this.later(() => { gsap.globalTimeline.timeScale(this.st.slow); this.st.ts = this.st.slow }, ms)
  }
  slowMo(v: number): void { this.st.slow = v; gsap.globalTimeline.timeScale(v); this.st.ts = v }
  /** Two confetti cannons from the table's front corners (above the post when overlay). */
  confetti(power = 1, overlay = false): void {
    if (this.st.reduced) return
    const cols: Vec3[] = [[0.83, 0.69, 0.22], [0.96, 0.94, 0.86], [0.95, 0.85, 0.55], [0.42, 0.06, 0.12]]
    for (const [x, z, s] of [[-0.4, -0.4, 1], [8.4, -0.4, -1]] as Vec3[]) {
      this.burst(x, 0.4, z, Math.round(70 * power), () => {
        const c = cols[Math.floor(Math.random() * cols.length)]!
        return { x, y: 0.4, z, vx: s * rnd(1.5, 4.2), vy: rnd(4.5, 8.5), vz: rnd(1.5, 6.5), g: 6, drag: 1.7, life: rnd(2.2, 3.4), size: rnd(0.035, 0.06),
          col: overlay ? [c[0] * 1.6, c[1] * 1.5, c[2] * 1.2, 1] : [...c, 1], kind: 4, rot: rnd(0, 6), spin: rnd(-12, 12), fade: 'late', floor: TABLE + 0.01, overlay }
      })
    }
    SFX.pop()
  }
  goldRain(n = 120, overlay = false): void {
    if (this.st.reduced) return
    this.burst(4, 5, 4, n, () => ({ x: rnd(-1.5, 9.5), y: rnd(4, 7.5), z: rnd(-1, 9), vx: rnd(-0.2, 0.2), vy: rnd(-2.2, -1.2), vz: rnd(-0.2, 0.2), g: 0.5, drag: 0.6,
      life: rnd(2.5, 4), size: rnd(0.03, 0.05), col: Math.random() < 0.7 ? [1.0, 0.75, 0.0, 1] : [0.96, 0.94, 0.86, 1], kind: 4, rot: rnd(0, 6), spin: rnd(-8, 8), fade: 'late', floor: TABLE + 0.01, overlay }))
  }

  /* ---------------------------------------------------------------- glass: cracks and shards */
  private spritePxToWorld(p: Body, spr: Sprite, x: number, y: number): Vec3 {
    const du = ((x - spr.ax) / spr.scale) * p.sx * (p.k ?? 1), dv = ((spr.ay - y) / spr.scale) * p.sy * (p.k ?? 1)
    return [p.x + du, p.y + dv / camera.CE, p.z]
  }
  /** Cracks a body from a blow (in its sprite's pixels). `stay`: they are there to be read, for as long as it
   * stands, so they show with reduced motion too; `keep`: only these of its lines; `now`: already cracked. */
  cracksOn(p: Body, impact: [number, number], dur = 0.6, opts: { stay?: boolean; now?: boolean; keep?: (l: FractureLine) => boolean } = {}): gsap.core.Timeline {
    const spr = this.bodySprite(p), full = 1.25, still = opts.now || this.st.reduced
    if (!spr) return gsap.timeline()
    p.frac = (opts.stay && p.frac) || fracture(spr, impact, CELLS[p.type])
    if (this.st.reduced && !opts.stay) return gsap.timeline()
    const cr = { p, spr, lines: opts.keep ? p.frac.lines.filter(opts.keep) : p.frac.lines, prog: still ? full : 0 }
    this.st.cracks.push(cr)
    return still ? gsap.timeline() : gsap.timeline().to(cr, { prog: full, duration: dur, ease: 'power1.in' })
  }
  shatter(p: Body, dir: [number, number] = [0, 1], power = 1, opts: { gray?: number; crown?: boolean } = {}): void {
    const spr = this.bodySprite(p)
    this.st.cracks = this.st.cracks.filter((c) => c.p !== p)
    p.state = 'gone'
    if (this.st.reduced || !spr) return
    const frac = p.frac ?? fracture(spr, [spr.w * 0.5, spr.h * 0.42], CELLS[p.type])
    const group = { spr, mat: p.mat ?? (p.color === 'w' ? 0 : 1), color: p.color, gray: opts.gray ?? 0, list: [] as SceneState['shards'][number]['list'], z: p.z }
    for (const cell of frac.cells) {
      const [wx, wy, wz] = this.spritePxToWorld(p, spr, cell.c[0], cell.c[1])
      const ru = wx - p.x, rv = wy - p.y - H_TYPE[p.type] * 0.45
      const rl = Math.hypot(ru, rv) || 1
      const sp = rnd(1.1, 2.9) * power
      const isTop = wy > p.y + H_TYPE[p.type] * 0.78
      const s = { cell, x: wx, y: wy, z: wz, vx: (ru / rl) * sp * 0.8 + dir[0] * sp * 0.7, vy: (rv / rl) * sp * 0.6 + rnd(1.0, 3.0) * power,
        vz: rnd(-0.6, 0.6) * sp + dir[1] * sp * 0.5, rot: 0, spin: rnd(-11, 11) * power, life: rnd(1.7, 2.7), age: 0, sc: p.sx * (p.k ?? 1) }
      if (opts.crown && isTop) { s.vy += 4.2; s.spin *= 1.6; s.life += 0.8 }
      group.list.push(s)
    }
    this.st.shards.push(group)
  }
  private stepShards(dt: number): void {
    const st = this.st
    for (let gi = st.shards.length - 1; gi >= 0; gi--) {
      const g = st.shards[gi]!
      let alive = 0
      for (const s of g.list) {
        s.age += dt
        if (s.age > s.life) continue
        alive++
        s.vy -= 9.0 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; s.rot += s.spin * dt
        const onBoard = s.x > -st.fr && s.x < 8 + st.fr && s.z > -st.fr && s.z < 8 + st.fr
        const floor = onBoard ? 0.01 : TABLE + 0.01
        if (s.y < floor) { s.y = floor; s.vy = Math.abs(s.vy) * 0.28; s.vx *= 0.55; s.vz *= 0.55; s.spin *= 0.5; if (Math.abs(s.vy) < 0.4) s.vy = 0 }
      }
      if (!alive) st.shards.splice(gi, 1)
    }
  }

  /* ---------------------------------------------------------------- the frame */
  fogHides(r: number): boolean { return this.st.fog.v > 0.5 && r >= 4 }

  private buildFrame(): Frame {
    const st = this.st, r = this.r!
    const { cam, inv } = this.matrices()
    const lamp = this.lampPos()
    const SE = camera.SE, CE = camera.CE, PK = this.pieceScale()
    const AFF = this.aff
    const ter: number[] = []
    for (const t of st.terrain.slice(0, TERRAIN_MOST)) ter.push(t.f, t.r, t.type, t.p)
    const { hue, crown } = st
    const wave: Frame['hue'] = [hue.front, hue.dir, hue.k, hue.edge], crowns: Frame['crown'] = [...crown.ranks, crown.cut, crown.lit]
    const mk: number[] = []
    // while choosing, the last move's squares go down like the rest
    const calm = 1 - st.pick.k
    if (st.last) mk.push(st.last[0][0], st.last[0][1], 4, calm, st.last[1][0], st.last[1][1], 4, calm)
    for (const l of st.lights) mk.push(l.f, l.r, 6, l.k)
    if (st.sel) mk.push(st.sel.f, st.sel.r, 1, 1)
    for (const m of st.legal) if (m.cap && !this.fogHides(m.r)) mk.push(m.f, m.r, 3, 1)
    if (st.check) mk.push(st.check.f, st.check.r, 5, st.check.k)
    const marks = new Float32Array(mk.slice(0, 96))
    // the board is cached: redraw it when the camera, the lamp, the marks or the terrain change,
    // and every other frame while lava or announced terrain is alive
    const q = (v: number, s: number) => Math.round(v / s)
    const key = AFF.map((v) => v.toFixed(2)).join(',') + '|' + st.dpr + '|' + q(lamp[0], 0.02) + ',' + q(lamp[2], 0.02) + ',' + q(st.lamp.i, 0.01) + '|' +
      mk.join(',') + '|' + ter.map((v) => v.toFixed(3)).join(',') + '|' + st.post.dark.toFixed(3) + st.post.sweep.toFixed(3) + '|' + st.pick.bits.join(',') + ',' + st.pick.k.toFixed(2) + '|' + [...wave, ...crowns].map((v) => v.toFixed(2)).join(',')
    const boardDirty = key !== st.boardKey
    st.boardKey = key

    const items: Draw[] = []
    const shadows: Shadow[] = [], blobs: Blob[] = [], reflections: SpriteDraw[] = [], rings: Ring[] = []
    type Placed = { x: number; y: number; z: number; sx: number; sy: number; rot: number; alpha: number; dx?: number; k?: number; burn?: number; gray?: number; lift?: number; dust?: number; frost?: number; dim?: number; tintCol?: Vec3; tintA?: number; sink?: number }
    const addPiece = (p: Placed, spr: Sprite, mat: number, extra: Partial<SpriteDraw> = {}): SpriteDraw => {
      const [u, v] = this.uvOf(p.x + (p.dx ?? 0), p.y, p.z)
      const cr = Math.cos(p.rot), sr = Math.sin(p.rot), k = (p.k ?? 1) / spr.scale
      const light = this.lightFor(p.x, p.y + 0.6, p.z, lamp)
      const axisPx = (AFF[0]! * u + AFF[2]! * v + AFF[4]!) * st.dpr
      return {
        kind: 'sprite', spr, anchor: [u, v], axU: [cr * k * p.sx, sr * k * p.sx], axV: [-sr * k * p.sy, cr * k * p.sy], mat, light,
        alpha: p.alpha, burn: p.burn ?? 0, gray: p.gray ?? 0, lift: p.lift ?? 0, dust: p.dust ?? 0, frost: p.frost ?? 0,
        tint: p.dim ? [0.010, 0.020, 0.016, 0.66 * p.dim] : p.tintCol ? [...p.tintCol, p.tintA ?? 0] : [0, 0, 0, 0], sink: p.sink ?? 0, axisPx, z: p.z, ...extra,
      }
    }
    const FR = st.fr
    const ground = (x: number, z: number) => (x > -FR && x < 8 + FR && z > -FR && z < 8 + FR ? 0 : TABLE)
    const castShadow = (p: Placed, spr: Sprite, a = 0.55) => {
      const g0 = ground(p.x, p.z)
      let gx = p.x - lamp[0], gz = p.z - lamp[2]
      const gl = Math.hypot(gx, gz) || 1; gx /= gl; gz /= gl
      const cot = gl / (lamp[1] - g0)
      const h = Math.max(0, p.y - g0)
      const [u, v] = this.uvOf(p.x + gx * h * cot, g0, p.z + gz * h * cot)
      const k = (p.k ?? 1) / spr.scale
      const axV: [number, number] = [((gx * cot) / CE) * k * p.sy, ((gz * SE * cot) / CE) * k * p.sy]
      const axU: [number, number] = [k * p.sx * gz, -k * p.sx * gx * SE]
      if (gz < 0) { axU[0] = -axU[0]; axU[1] = -axU[1] }
      const fade = clamp(1 - h * 0.5, 0.15, 1) * p.alpha
      shadows.push({ spr, anchor: [u, v], axU, axV, a: a * fade, dust: p.dust ?? 0 })
      const [bu, bv] = this.uvOf(p.x, g0, p.z)
      const br = 0.33 * (1 + h * 0.6) * (p.k ?? 1)
      blobs.push({ c: [bu, bv], r: [br * p.sx, br * SE * p.sx], a: 0.55 * clamp(1 - h * 0.9, 0.1, 1) * p.alpha })
    }
    // the mirror image is only a sheen at the base: it fades before it reaches the next square
    const reflect = (it: SpriteDraw, p: Placed, g0: number, refLen = 2) => {
      const [u, v] = this.uvOf(p.x + (p.dx ?? 0), 2 * g0 - p.y, p.z)
      reflections.push({ ...it, anchor: [u, v], axV: [-it.axV[0], -it.axV[1]], alpha: p.alpha * clamp(1 - (p.y - g0) * 1.6, 0, 1), refLen })
    }
    // light from lava falls on nearby pieces; an ice slab lifts what stands on it
    const glowAt = (x: number, z: number): Vec3 => {
      let g = 0
      for (const t of st.terrain) if (t.type === GROUND.lava) { const d = Math.hypot(x - t.f - 0.5, z - t.r - 0.5); g += Math.exp(-d * 1.7) * clamp(t.p, 0, 1) }
      return [0.95 * g, 0.28 * g, 0.05 * g]
    }
    const iceLift = (x: number, z: number) => {
      const t = st.terrain.find((t) => t.type === GROUND.ice && t.f === Math.floor(x) && t.r === Math.floor(z))
      return t ? 0.12 * clamp(t.p, 0, 1) : 0
    }
    // the plates of a shield, the far half behind its piece and the near one before it, still opening out
    const wear = (p: ScenePiece, q: Placed, it: SpriteDraw) => {
      const { k, split } = p.armor!, up = Math.min(1, k), open = 1 + 0.30 * (1 - k), glow = it.glow!
      it.glow = [glow[0] + 0.05 * up, glow[1] + 0.62 * up, glow[2] + 0.48 * up]
      for (const [type, dz] of [['armorB', 0.003], ['armorF', -0.003]] as const) {
        const half: Placed = { x: q.x, z: q.z, dx: q.dx, sy: q.sy, rot: q.rot, alpha: q.alpha, k: PK, dim: q.dim, sx: q.sx * open, y: q.y - (1 - up) * H_TYPE[type] * PK, sink: 1 - up }
        const spr = st.spr[type + ':stand']
        if (spr) items.push(addPiece(half, spr, 1, { glow: [0.04, 0.30, 0.24], z: p.z + dz }))
      }
      if (split) Object.assign(split, { x: p.x, y: q.y, z: p.z, dx: p.dx, sx: p.sx, sy: p.sy, k: PK })
    }
    for (const p of st.pieces) {
      if (p.state === 'gone' || p.alpha * p.vis <= 0.002) continue
      const spr = this.pieceSprite(p), mat = p.color === 'w' ? 0 : 1
      p.k = PK
      const lift = p.state === 'board' ? iceLift(p.x, p.z) : 0
      const q: Placed = { ...p, y: p.y + lift, alpha: p.alpha * p.vis }
      const it = addPiece(q, spr, mat)
      it.glow = glowAt(p.x, p.z)
      if (p.temp) it.mint = [p.temp.left, H_TYPE[p.type]]
      if (p.armor) wear(p, q, it)
      items.push(it)
      castShadow(q, spr)
      if (q.y < 0.6 && ground(p.x, p.z) === 0 && p.pose === 'stand') reflect(it, q, 0, (0.36 * SE) / (H_TYPE[p.type] * PK * CE))
    }
    // what the cards built: it comes up out of its own square, so what has not risen yet is not drawn
    for (const w of st.props) {
      if (w.state === 'gone' || w.rise <= 0.01) continue
      const spr = this.bodySprite(w)
      if (!spr) continue
      const q: Placed = { x: w.x, z: w.z, sx: w.sx, sy: w.sy, dx: w.dx, rot: 0, alpha: 1, dim: 0.5 * st.pick.k, y: -(1 - w.rise) * H_TYPE[w.type], sink: Math.max(0, 1 - w.rise) }
      const it = addPiece(q, spr, w.mat ?? 0)
      items.push(it)
      castShadow({ ...q, y: 0, alpha: Math.min(1, w.rise) }, spr, 0.6)
      if (w.rise > 0.9) reflect(it, { ...q, y: 0 }, 0, 0.5)
    }
    // the dots of the legal moves sit above everything, so a piece in front or the fog never hides
    // one; a dot whose square has a piece standing just in front slides to the back of the square
    const dots = st.legal.filter((m) => this.fogHides(m.r) || !m.cap).map((m) => {
      let zc = m.r + 0.5
      const front = st.pieces.find((q) => q.state === 'board' && q.f === m.f && q.r === m.r - 1 && q.alpha * q.vis > 0.3)
      if (front) {
        const top = front.z + ((H_TYPE[front.type] * PK + Math.max(0, front.y)) * CE) / SE
        if (top > zc - 0.17) zc = Math.min(m.r + 0.80, top + 0.17)
      }
      const [u, v] = this.uvOf(m.f + 0.5, 0, zc)
      return { c: [u, v] as [number, number], r: [0.15, 0.15 * SE] as [number, number], solid: true }
    })
    const piles = st.piles.map((pl) => {
      const [u, v] = this.uvOf(pl.x, 0.002, pl.z), R = pl.r * 0.82, h = R * 0.62
      return { c: [u, v + h * CE * 0.5] as [number, number], r: [R * 1.25, R * 1.25 * SE + h * CE * 0.5] as [number, number], h, a: pl.a, col: pl.col }
    })
    // captured pieces: one of each kind, a counter on its corner
    for (const l of st.lying) {
      if (l.alpha <= 0.002) continue
      const spr = this.spriteOf(l.type, 'lie')
      if (!spr) continue
      const s = 0.82 * (1 + 0.14 * l.bump)
      const o: Placed = { x: l.x, y: l.y, z: l.z, sx: s, sy: s, rot: l.rot, alpha: l.alpha }
      const it = addPiece(o, spr, l.color === 'w' ? 0 : 1)
      items.push(it); reflect(it, o, TABLE, 0.55)
      const [bu, bv] = this.uvOf(l.x + 0.05, TABLE, l.z - 0.02)
      blobs.push({ c: [bu, bv], r: [0.62, 0.20], a: 0.5 * l.alpha })
      if (l.mint) { const [mu, mv] = this.uvOf(l.x, TABLE, l.z); rings.push({ c: [mu, mv], r: [0.55, 0.55 * SE], a: 0.7 * l.alpha, col: [0.25, 1.4, 1.1] }) }
    }
    const flatsA: Frame['flatsA'] = []
    const ck = st.spr['clock:stand']
    if (!st.phone && ck && this.dispTex && this.inkTex && this.shadowTex) {
      // the clock jolts when a button is struck
      const h = st.ck.hit, jolt = h * Math.cos((1 - h) * 24)
      this.drawClockFace()
      const co: Placed = { x: CLOCK_AT.x, y: TABLE - 0.02 * jolt, z: CLOCK_AT.z, sx: 1 + 0.008 * jolt, sy: 1 - 0.018 * jolt, rot: (st.ck.side === this.me ? -1 : 1) * 0.006 * jolt, alpha: 1, gray: st.post.grayAll }
      const ci = addPiece(co, ck, 3, { objTex: this.dispTex, order: 0 })
      items.push(ci)
      castShadow({ ...co, y: TABLE }, ck, 0.30); reflect(ci, { ...co, y: TABLE }, TABLE)
      const bt = st.spr['button:stand']
      if (bt) {
        const yc = Math.cos((20 * Math.PI) / 180), ys = Math.sin((20 * Math.PI) / 180)
        const rot = (dx: number, dz: number): [number, number] => [CLOCK_AT.x + dx * yc + dz * ys, CLOCK_AT.z - dx * ys + dz * yc]
        for (const [c, dx] of [[this.opp, -0.84], [this.me, 0.84]] as [Color, number][]) {
          const [bx, bz] = rot(dx, 0.30)
          const bo: Placed = { x: bx, y: TABLE + 1.55 - st.buttons[c] * 1.3 - 0.026 * jolt, z: bz, sx: 1, sy: 1, rot: 0, alpha: 1 }
          items.push(addPiece(bo, bt, 1, { order: 1 }))
        }
      }
      // the score book, open on the table
      const bk = st.spr['book:stand']
      if (bk) {
        const bo: Placed = { x: BOOK_AT.cx, y: TABLE, z: BOOK_AT.cz, sx: 1, sy: 1, rot: 0, alpha: 1, gray: st.post.grayAll }
        const bi = addPiece(bo, bk, 3, { objTex: this.inkTex })
        bi.z = BOOK_AT.cz + 3.0
        items.push(bi)
        const sw = BOOK_AT.hw + 0.45, sd = BOOK_AT.hd + 0.45, sx = BOOK_AT.cx + 0.16, sz = BOOK_AT.cz + 0.08
        flatsA.push({ tex: this.shadowTex, n: [0, 1, 0], alpha: 0.8, corners: [
          [sx - sw, TABLE + 0.003, sz + sd], [sx + sw, TABLE + 0.003, sz + sd], [sx - sw, TABLE + 0.003, sz - sd], [sx + sw, TABLE + 0.003, sz - sd],
        ] })
      }
    }
    // shards, one body per voronoi cell
    for (const g of st.shards) {
      let nv = 0
      for (const s of g.list) nv += s.cell.poly.length * 3
      const data = new Float32Array(nv * 6)
      let n = 0
      const k = 1 / g.spr.scale
      for (const s of g.list) {
        if (s.age > s.life) continue
        const a = s.age > s.life - 0.5 ? (s.life - s.age) / 0.5 : 1
        const [cu, cv] = this.uvOf(s.x, s.y, s.z)
        const c = Math.cos(s.rot), sn = Math.sin(s.rot), P = s.cell.poly, C = s.cell.c
        const put = (pt: [number, number]) => {
          const dx = (pt[0] - C[0]) * k * s.sc, dy = -(pt[1] - C[1]) * k * s.sc
          data[n * 6] = cu + dx * c - dy * sn; data[n * 6 + 1] = cv + dx * sn + dy * c
          data[n * 6 + 2] = pt[0] / g.spr.w; data[n * 6 + 3] = pt[1] / g.spr.h; data[n * 6 + 4] = s.rot; data[n * 6 + 5] = a; n++
        }
        for (let i = 0; i < P.length; i++) { put(C); put(P[i]!); put(P[(i + 1) % P.length]!) }
      }
      items.push({ kind: 'shards', spr: g.spr, mat: g.mat, light: this.lightFor(4, 0.6, g.z, lamp), data, n, z: g.z - 0.01, axisPx: 0, gray: g.gray })
    }
    // fissures: a dark split with light leaking through, growing from the blow
    for (const cr of st.cracks) {
      const p = cr.p, spr = cr.spr
      if (p.state === 'gone' || (p.on && (p.on.state !== 'board' || p.on.alpha * p.on.vis < 0.5))) continue
      const lines = cr.lines, data = new Float32Array(lines.length * 10)
      let n = 0
      const toUv = (x: number, y: number) => { const [wx, wy, wz] = this.spritePxToWorld(p, spr, x, y); return this.uvOf(wx + p.dx, wy, wz) }
      const pr = clamp(cr.prog, 0, 1), glow = 0.12 + 0.48 * pr * pr
      for (const l of lines) {
        const rr = clamp((cr.prog - l.thr) / 0.10, 0, 1)
        if (rr <= 0) continue
        const e: [number, number] = [l.p0[0] + (l.p1[0] - l.p0[0]) * rr, l.p0[1] + (l.p1[1] - l.p0[1]) * rr]
        const a = toUv(l.p0[0], l.p0[1]), b = toUv(e[0], e[1])
        data.set([a[0], a[1], b[0], b[1], l.p0[0] / spr.w, l.p0[1] / spr.h, e[0] / spr.w, e[1] / spr.h, Math.max(0.45, l.w || 1) * st.dpr, glow], n * 10)
        n++
      }
      items.push({ kind: 'lines', spr, data, n, col: p.crackCol ?? (p.color === 'w' ? [1.7, 1.8, 2.0] : [2.0, 1.25, 0.45]), z: p.z - 0.005, glowW: p.crackW ? 2.6 : 1.5 + 1.4 * pr, darkW: p.crackW })
    }
    items.sort((a, b) => b.z - a.z || (a.order ?? 0) - (b.order ?? 0))
    for (const g of st.rings) { const [u, v] = this.uvOf(g.x, g.ground, g.z); rings.push({ c: [u, v], r: [g.r, g.r * SE], a: g.a, col: g.col }) }
    const fog = st.fog.v
    // the fog covers the other side's half (ranks 5 to 8 as drawn); each of my pieces keeps its
    // whole square clear inside it
    const holes: number[] = []
    if (fog > 0) for (const p of st.pieces) if (p.color === this.me && p.state === 'board') holes.push(p.x, p.z, H_TYPE[p.type] * PK + Math.max(0, p.y) + 0.15, 0)
    if (fog > 0) for (const w of st.props) if (w.state === 'board') holes.push(w.x, w.z, H_TYPE[w.type] + 0.1, 0)
    const ice: number[] = []
    for (const t of st.terrain) if (t.type === GROUND.ice && t.p > 0.2) ice.push(t.f, t.r, 0, Math.min(1, t.p))
    // hot air above open lava
    const heat: number[] = []
    if (!st.reduced && st.layout) for (const t of st.terrain) if (t.type === GROUND.lava && t.p > 0.3) {
      const [X, Y] = this.pxOf(t.f + 0.5, 0.35, t.r + 0.5)
      heat.push(X * st.dpr, Y * st.dpr, st.layout.S * 0.8 * st.dpr, Math.min(1, t.p) * 0.9)
    }
    const P = st.post
    return {
      cam, inv, time: st.time, lamp, lampI: st.lamp.i, glyphs: this.glyphTex!,
      px: 1 / (Math.hypot(AFF[0]!, AFF[1]!) * st.dpr),
      ter: new Float32Array(ter), marks, pick: st.pick.bits, pickK: st.pick.k, boardDark: P.dark, sweep: P.sweep, boardDirty,
      hue: wave, hueDark: hue.dark, hueLight: hue.light, crown: crowns,
      boardAnim: st.terrain.some((t) => ALIVE.has(t.type)), boardEvery: st.lowFx ? 3 : 2,
      flatsA, draws: items, blobs, shadows, reflections, rings, dots, piles,
      fog, fogHalf: fog > 0 ? 4.0 : -9, holes: new Float32Array(holes.slice(0, 64)), ice: new Float32Array(ice.slice(0, 24)),
      heat: new Float32Array(heat.slice(0, 24)),
      partData: r.partData, partN: this.packParts(r.partData, false), ovData: r.ovData, ovN: this.packParts(r.ovData, true),
      cere: st.cere.v, fr: st.fr, table: TABLE, coordIn: st.phone ? 1 : 0,
      waves: new Float32Array(st.waves.slice(0, 4).flatMap((w) => [w.x * st.dpr, w.y * st.dpr, w.r * st.dpr, w.s])),
      flash: new Float32Array([P.fl.r, P.fl.g, P.fl.b, P.fl.a]), bloom: P.bloom, sat: P.sat, expo: P.expo, bars: P.bars, vig: P.vig,
      spot: new Float32Array([P.spot[0] * st.dpr, P.spot[1] * st.dpr, P.spot[2] * st.dpr]), spotK: P.spotK,
    }
  }

  /* ---------------------------------------------------------------- the room at rest */
  // dust in the lamp light, sparks off open lava
  private ambient(dt: number): void {
    const st = this.st
    if (st.reduced) return
    const lamp = this.lampPos()
    this.ambT -= dt; this.lavaT -= dt
    if (st.fog.v > 0.05) { if (st.parts.some((p) => p.dust)) st.parts = st.parts.filter((p) => !p.dust) }
    else if (!st.phone && this.ambT <= 0) {
      this.ambT = 0.12
      if (st.parts.filter((p) => p.dust).length < 46) {
        const a = rnd(0, Math.PI * 2), r = rnd(0, 3.4)
        this.spawn({ dust: true, x: lamp[0] + Math.cos(a) * r, y: rnd(0.4, 3.2), z: lamp[2] + Math.sin(a) * r * 0.8, vx: rnd(-0.05, 0.05), vy: rnd(-0.03, 0.04), vz: rnd(-0.05, 0.05),
          life: rnd(5, 9), size: rnd(0.008, 0.016), col: [1.4, 1.2, 0.9, 0.55], kind: 2, fade: 'in-out' })
      }
    }
    if (this.lavaT <= 0) {
      this.lavaT = rnd(0.25, 0.6)
      const lv = st.terrain.filter((t) => t.type === GROUND.lava && t.p >= 1)
      const t = lv[Math.floor(Math.random() * lv.length)]
      if (t) {
        const x = t.f + rnd(0.2, 0.8), z = t.r + rnd(0.2, 0.8)
        this.burst(x, 0.02, z, 5, () => ({ x, y: 0.03, z, vx: rnd(-0.4, 0.4), vz: rnd(-0.3, 0.3), vy: rnd(1.2, 2.4), g: 5, life: rnd(0.4, 0.8), size: rnd(0.012, 0.022),
          col: [3.0, 1.0, 0.25, 1], kind: 1, streak: 0.04, floor: 0 }))
        this.spawn({ x, y: 0.05, z, vy: 0.35, vx: rnd(-0.1, 0.1), life: 1.2, size: 0.08, size1: 0.3, col: [0.12, 0.1, 0.09, 0.35], kind: 5 })
      }
    }
  }

  private readonly frame = (now: number): void => {
    if (this.disposed) return
    const st = this.st
    const rawDt = Math.max(0, (now - this.lastT) / 1000), rdt = Math.min(0.05, rawDt)
    this.lastT = now
    const dt = rdt * st.ts
    st.time += dt
    st.trauma = Math.max(0, st.trauma - rdt * 1.5)
    const F = st.post.fl
    if (F.a > 0) F.a = Math.max(0, F.a - rdt * (F.decay || 2) * (0.6 + F.a * 1.2))
    // the running clock counts in real time between the server's views
    if (st.running) st.clock[st.running] = Math.max(0, st.clock[st.running] - rdt)
    this.ambient(dt)
    this.stepParts(dt); this.stepShards(dt)
    // the other side's pieces fade out while they stand in the fogged half
    const fogOn = st.fog.v > 0.5
    for (const p of st.pieces) {
      const target = fogOn && p.color === this.opp && p.z >= 4 ? 0 : 1
      p.vis += (target - p.vis) * (st.reduced ? 1 : Math.min(1, rawDt * 5))
    }
    stepChoice(this, rdt)
    if (!st.reduced) this.pieceEffects()
    if (this.r && st.layout && this.glyphTex) this.r.render(this.buildFrame())
    const dim = Math.max(st.post.spotK * 0.85, st.cere.v)
    if (Math.abs(dim - st.hudDim) > 0.01) { st.hudDim = dim; this.hud.dim(dim) }
    this.placeMults()
    if (!this.seal.hidden && st.sealPiece) {
      const [X, Y] = this.pxOf(st.sealPiece.x, H_TYPE[st.sealPiece.type] + 0.25, st.sealPiece.z)
      this.seal.style.left = X + 'px'; this.seal.style.top = Y + 'px'
    }
    this.fpsAcc += rdt; this.fpsN++
    if (this.fpsAcc > 1) {
      const fps = this.fpsN / this.fpsAcc
      this.fpsAcc = 0; this.fpsN = 0
      // the image stays at the screen's own density; a slow device refreshes live terrain less often
      if (fps < 40) { if (++this.slowSecs >= 2) st.lowFx = true } else this.slowSecs = 0
    }
    this.raf = requestAnimationFrame(this.frame)
  }

  // embers on a smouldering piece, flames on a burning one, sand off a crumbling one
  private pieceEffects(): void {
    const PK = this.pieceScale()
    for (const p of this.st.pieces) {
      if (p.state !== 'board') continue
      if (p.smolder && Math.random() < 0.35) {
        this.spawn({ x: p.x + rnd(-0.2, 0.2), y: 0.05, z: p.z + rnd(-0.1, 0.1), vy: rnd(0.4, 0.9), vx: rnd(-0.1, 0.1), life: rnd(0.4, 0.8), size: rnd(0.03, 0.06), size1: 0.01, col: [3, 1.1, 0.25, 0.9], kind: 2 })
      }
      if (p.burning) {
        const lvl = p.burn * H_TYPE[p.type] * PK
        for (let i = 0; i < 3; i++) this.spawn({ x: p.x + rnd(-0.18, 0.18), y: p.y + lvl + rnd(-0.05, 0.08), z: p.z + rnd(-0.1, 0.1), vx: rnd(-0.15, 0.15), vy: rnd(0.8, 1.6),
          life: rnd(0.35, 0.7), size: rnd(0.05, 0.10), size1: 0.02, col: [3.0, rnd(0.9, 1.4), 0.25, 0.9], kind: 2, drag: 1.5 })
        if (Math.random() < 0.6) this.spawn({ x: p.x + rnd(-0.1, 0.1), y: p.y + lvl + 0.2, z: p.z, vx: rnd(-0.1, 0.1), vy: rnd(0.6, 1.0), life: rnd(1.4, 2.2), size: 0.1, size1: rnd(0.5, 0.8), col: [0.09, 0.08, 0.075, 0.42], kind: 5 })
        if (Math.random() < 0.5) this.spawn({ x: p.x + rnd(-0.2, 0.2), y: p.y + lvl, z: p.z, vx: rnd(-0.6, 0.6), vy: rnd(1.0, 2.4), g: 1.2, life: rnd(0.6, 1.2), size: 0.015, col: [3, 1.2, 0.3, 1], kind: 1, streak: 0.03 })
      }
      if (p.dusting) {
        // grains fall from the crumbling line, bounce once and settle round the square
        const obs = p.color === 'b', top = clamp(1.06 - p.dust * 1.18, 0, 1) * H_TYPE[p.type] * PK
        const w = 0.22 * PK * (0.55 + 0.45 * (1 - top / (H_TYPE[p.type] * PK)))
        for (let i = 0; i < 7; i++) this.spawn({ x: p.x + rnd(-w, w), y: p.y + top, z: p.z + rnd(-0.06, 0.06), vx: rnd(-0.35, 0.35), vy: rnd(-0.3, 0.4), vz: rnd(-0.25, 0.25),
          g: 7.5, drag: 0.5, floor: 0.004, life: rnd(8, 13), size: rnd(0.007, 0.014), col: obs ? [0.06, 0.055, 0.06, 1] : [0.78, 0.82, 0.86, 1], kind: 7, fade: 'late' })
        if (Math.random() < 0.25) this.spawn({ x: p.x + rnd(-w, w), y: p.y + top, z: p.z, vx: rnd(-0.2, 0.2), vy: rnd(0.1, 0.4), vz: rnd(-0.1, 0.1), drag: 2.5, life: rnd(0.8, 1.4), size: 0.05, size1: rnd(0.16, 0.26),
          col: obs ? [0.08, 0.075, 0.08, 0.35] : [0.7, 0.74, 0.78, 0.3], kind: 0 })
        if (!obs && Math.random() < 0.12) this.glint(p.x + rnd(-w, w), p.y + top, p.z, 0.08, 0.3, [2.2, 2.4, 2.6])
      }
    }
  }

  /** The counter on each captured piece: a round badge pinned to the lying piece's own corner. */
  private placeMults(): void {
    const host = this.mults, lying = this.st.lying
    while (host.children.length < lying.length) host.appendChild(el('span', 'chess-mult'))
    const zoomS = Math.hypot(this.aff[0]!, this.aff[1]!)
    Array.from(host.children).forEach((node, i) => {
      const e = node as HTMLElement
      const l = lying[i]
      const spr = l && this.spriteOf(l.type, 'lie')
      if (!l || !spr || l.count < 2 || l.alpha < 0.5) { e.hidden = true; return }
      e.hidden = false
      const text = '×' + l.count
      if (e.textContent !== text) e.textContent = text
      const s = 0.82 * (1 + 0.14 * l.bump), k = (s / spr.scale) * zoomS
      const [ax, ay] = this.pxOf(l.x, l.y, l.z)
      const X = ax + (spr.w - spr.ax) * k - spr.w * k * 0.14, Y = ay - spr.ay * k + spr.h * k * 0.30
      e.style.transform = `translate(${X.toFixed(1)}px, ${Y.toFixed(1)}px) translate(-50%, -50%) scale(${1 + 0.3 * l.bump})`
    })
  }

  /* ---------------------------------------------------------------- the score book and the clock */
  private drawGlyphs(): void {
    // seen from Black the plates read h..a and 8..1: the atlas is drawn in that order
    const g = this.glyphs.getContext('2d')
    if (!g) return
    const chars = this.me === 'b' ? 'hgfedcba87654321' : 'abcdefgh12345678'
    g.clearRect(0, 0, this.glyphs.width, this.glyphs.height); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'
    ;['168px Limelight, serif', '700 176px "Josefin Sans", sans-serif'].forEach((font, set) => {
      g.font = font
      const cap = g.measureText('8').actualBoundingBoxAscent // one baseline for the whole set
      for (let i = 0; i < 16; i++) { const c = i + set * 16; g.fillText(chars[i]!, (c % 4) * 256 + 128, Math.floor(c / 4) * 256 + 128 + cap / 2) }
    })
  }
  private drawShadowTex(): void {
    const g = this.shadowCv.getContext('2d')
    if (!g) return
    g.clearRect(0, 0, 256, 256)
    g.filter = 'blur(14px)'; g.fillStyle = 'rgba(0,0,0,0.9)'; g.fillRect(34, 34, 188, 188); g.filter = 'none'
  }
  moveText(i: number, k: number): string {
    return this.st.hidden.has(i + ':' + k) ? '…' : (this.st.moves[i]?.[k] ?? '')
  }
  /** The open spread: moves on the left page, the chaos log and the opening on the right; the
   * book model bends it. */
  drawInk(): void {
    const st = this.st, g = this.ink.getContext('2d')
    if (!g) return
    const W = this.ink.width, H = this.ink.height, gut = W / 2
    g.clearRect(0, 0, W, H)
    const INK = '#2a1a10', FAINT = 'rgba(42,26,16,0.66)'
    g.textBaseline = 'alphabetic'; g.textAlign = 'left'
    const L0 = 74, top = 440, rowH = 168, rows = st.result ? 7 : 10
    g.fillStyle = INK; g.font = '132px Limelight, serif'; g.fillText(t('chess.book.match'), L0, 200)
    g.font = '700 60px "Josefin Sans", sans-serif'; g.fillStyle = FAINT
    g.fillText(t('chess.book.white'), L0 + 80, 350); g.fillText(t('chess.book.black'), L0 + 390, 350)
    g.strokeStyle = 'rgba(42,26,16,0.22)'; g.lineWidth = 4
    for (let i = 0; i <= 10; i++) { g.beginPath(); g.moveTo(L0 - 10, top + i * rowH); g.lineTo(gut - 60, top + i * rowH); g.stroke() }
    const first = Math.max(0, st.moves.length - rows), lastW = st.moves.length - 1
    for (let i = first; i < st.moves.length; i++) {
      const rr = i - first, y = top + (rr + 1) * rowH - 40, m = st.moves[i]!
      g.fillStyle = FAINT; g.font = '700 84px "Josefin Sans", sans-serif'; g.fillText(i + 1 + '.', L0 - 6, y)
      for (const k of [0, 1]) {
        if (!m[k]) continue
        const text = this.moveText(i, k), x = L0 + (k ? 390 : 80)
        const isLast = i === lastW && (k === 1 || !m[1]) && st.inkTarget === 'move'
        g.save(); g.fillStyle = INK; g.font = '700 96px "Josefin Sans", sans-serif'
        let f = 96
        while (g.measureText(text).width > 290 && f > 60) { f -= 4; g.font = `700 ${f}px "Josefin Sans", sans-serif` }
        if (isLast && st.ink < 1) { const w = g.measureText(text).width; g.beginPath(); g.rect(x - 6, y - 110, (w + 16) * st.ink, 150); g.clip() }
        g.fillText(text, x, y)
        // the review's marks: ?? and ? in a dark red ink, ! in green
        const mark = typeof st.review === 'object' && st.review ? st.review.marks[i * 2 + k] : null
        if (mark) {
          const w = g.measureText(text).width
          g.fillStyle = mark === '!' ? '#1d6b3a' : '#8a1c1c'; g.font = '700 84px "Josefin Sans", sans-serif'
          g.fillText(mark, x + w + 6, y)
        }
        g.restore()
      }
    }
    // the result, inked under the moves: the score large, the reason on the line below
    if (st.result) {
      const used = Math.min(st.moves.length, rows), y = top + (used + 1) * rowH - 34, k = st.inkTarget === 'result' ? st.ink : 1
      g.save(); g.beginPath(); g.rect(L0 - 20, y - 150, (gut - 40 - L0) * k + 20, 200 + rowH * 2); g.clip()
      g.fillStyle = INK; g.font = '128px Limelight, serif'; g.fillText(st.result.score, L0 - 6, y)
      g.font = '700 92px "Josefin Sans", sans-serif'
      const words = st.result.why.split(' '), lines = ['']
      for (const w of words) {
        const cur = lines[lines.length - 1]!, text = (cur + ' ' + w).trim()
        if (g.measureText(text).width > gut - 100 - L0 && cur) lines.push(w); else lines[lines.length - 1] = text
      }
      lines.slice(0, 2).forEach((text, i) => g.fillText(text, L0, y + rowH - 16 + i * 120))
      if (st.verified !== null) {
        g.fillStyle = st.verified ? '#1d6b3a' : '#8a1c1c'; g.font = '700 70px "Josefin Sans", sans-serif'
        g.fillText(st.verified ? '✓ ' + t('chess.book.verified') : '✗ ' + t('chess.book.notVerified'), L0, y + rowH - 16 + Math.min(lines.length, 2) * 120 + 20)
      }
      g.restore()
    }
    const R0 = gut + 74, maxW = W - R0 - 60
    const fit = (text: string, size: number, weight: number, family: string) => {
      let f = size; g.font = `${weight} ${f}px ${family}`
      while (g.measureText(text).width > maxW && f > 40) { f -= 3; g.font = `${weight} ${f}px ${family}` }
    }
    if (st.result && st.review) { this.drawReview(g, R0, W - 60, INK, FAINT); if (this.inkTex && this.r) this.r.updateCanvasTex(this.inkTex, this.ink); return }
    g.fillStyle = INK; g.font = '132px Limelight, serif'; g.fillText(t('chess.book.chaos'), R0, 200)
    g.fillStyle = FAINT; fit(t('chess.book.opening'), 70, 700, '"Josefin Sans", sans-serif'); g.fillText(t('chess.book.opening'), R0, 320)
    const opening = st.opening || '—'
    g.fillStyle = INK; fit(opening, 92, 700, '"Josefin Sans", sans-serif'); g.fillText(opening, R0, 420)
    g.strokeStyle = 'rgba(42,26,16,0.22)'; g.beginPath(); g.moveTo(R0 - 10, 470); g.lineTo(W - 60, 470); g.stroke()
    const evs = st.events.slice(-7)
    if (!evs.length) {
      g.font = '700 80px "Josefin Sans", sans-serif'; g.fillStyle = 'rgba(42,26,16,0.72)'
      const [l1, l2] = t('chess.book.noEvents').split('\n')
      g.fillText(l1 ?? '', R0, 620); if (l2) g.fillText(l2, R0, 716)
    }
    evs.forEach((e, i) => {
      const y = 650 + i * 240
      const isLast = i === evs.length - 1 && st.inkTarget === 'event'
      g.save(); g.translate(R0 + 6, y); g.rotate(-0.025)
      g.globalAlpha = isLast ? Math.min(1, st.ink * 1.2) : 0.94
      fit(e.text, 98, 400, 'Limelight, serif')
      const tw = g.measureText(e.text).width
      g.strokeStyle = '#0a7d68'; g.lineWidth = 7; roundRect(g, -24, -104, tw + 52, 144, 12); g.stroke()
      g.fillStyle = '#0a7d68'; g.fillText(e.text, 2, 4)
      g.restore()
      g.fillStyle = FAINT; g.font = '700 66px "Josefin Sans", sans-serif'; g.fillText(noteBy(t, e), R0 + 8, y + 110)
    })
    if (this.inkTex && this.r) this.r.updateCanvasTex(this.inkTex, this.ink)
  }
  /** The right page after the end: White's winning chance move by move (a gold line over the 50%
   * rule) and up to four key moments; "analysing…" until the review comes. */
  private drawReview(g: CanvasRenderingContext2D, R0: number, R1: number, INK: string, FAINT: string): void {
    const st = this.st, review = st.review
    g.fillStyle = INK; g.font = '132px Limelight, serif'; g.fillText(t('chess.book.review'), R0, 200)
    if (review === 'pending' || !review) {
      g.fillStyle = FAINT; g.font = '700 80px "Josefin Sans", sans-serif'; g.fillText(t('chess.book.analysing'), R0, 360)
      return
    }
    const x0 = R0, x1 = R1, y0 = 300, y1 = 1000, n = Math.max(1, review.chances.length - 1)
    const X = (i: number) => x0 + ((x1 - x0) * i) / n, Y = (c: number) => y1 - ((y1 - y0) * c) / 100
    g.strokeStyle = 'rgba(42,26,16,0.35)'; g.lineWidth = 4; g.strokeRect(x0, y0, x1 - x0, y1 - y0)
    g.setLineDash([18, 14]); g.beginPath(); g.moveTo(x0, Y(50)); g.lineTo(x1, Y(50)); g.stroke(); g.setLineDash([])
    // the chaos events, mint ticks on the time line
    g.strokeStyle = '#0a7d68'; g.lineWidth = 6
    for (const e of st.events) { const x = X(Math.min(n, (e.after + 1) * 2)); g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y0 + 40); g.stroke() }
    g.strokeStyle = '#a8842c'; g.lineWidth = 10; g.lineJoin = 'round'; g.beginPath()
    review.chances.forEach((c, i) => (i ? g.lineTo(X(i), Y(c)) : g.moveTo(X(i), Y(c))))
    g.stroke()
    g.fillStyle = FAINT; g.font = '700 54px "Josefin Sans", sans-serif'
    g.fillText(t('chess.book.whiteChance'), x0, y0 - 24)
    review.lines.slice(0, 4).forEach((line, i) => {
      g.fillStyle = INK; g.font = '700 70px "Josefin Sans", sans-serif'
      let f = 70
      while (g.measureText(line).width > x1 - x0 && f > 40) { f -= 3; g.font = `700 ${f}px "Josefin Sans", sans-serif` }
      g.fillText(line, x0, 1150 + i * 150)
    })
  }

  /** Inks a new line with the pen's stroke (the last move, an event or the result). */
  inkIn(target: SceneState['inkTarget'], duration: number): void {
    const st = this.st
    st.ink = 0; st.inkTarget = target; this.drawInk()
    gsap.to(st, { ink: 1, duration: st.reduced ? 0 : duration, ease: 'none', onUpdate: () => this.drawInk() })
  }

  /** The two displays: black glass, the time always sized to fit inside its window. */
  private drawClockFace(): void {
    const st = this.st
    const key = fmtClock(st.clock.b) + fmtClock(st.clock.w) + st.running
    if (key === this.faceKey) return
    this.faceKey = key
    const g = this.disp.getContext('2d')
    if (!g) return
    const W = this.disp.width, H = this.disp.height, hw = W / 2
    for (const [c, i] of [[this.opp, 0], [this.me, 1]] as [Color, number][]) { // the other side's window on the left
      const x = i * hw, run = st.running === c, tLeft = st.clock[c]
      const gr = g.createLinearGradient(0, 0, 0, H)
      if (run) { gr.addColorStop(0, '#1c160a'); gr.addColorStop(0.5, '#0d0a05'); gr.addColorStop(1, '#050403') }
      else { gr.addColorStop(0, '#060707'); gr.addColorStop(0.5, '#020202'); gr.addColorStop(1, '#010101') }
      g.fillStyle = gr; g.fillRect(x, 0, hw, H)
      const text = fmtClock(tLeft)
      g.fillStyle = tLeft < 10 && run ? '#ff8a7a' : run ? '#fff0b8' : '#3b372f'
      g.textAlign = 'center'; g.textBaseline = 'middle'
      let f = 200; g.font = `${f}px Limelight, serif`
      while ((g.measureText(text).width > hw * 0.80 || f > H * 0.66) && f > 40) { f -= 4; g.font = `${f}px Limelight, serif` }
      g.fillText(text, x + hw / 2, H / 2 + f * 0.04)
    }
    if (this.dispTex && this.r) this.r.updateCanvasTex(this.dispTex, this.disp)
  }
  /** The struck button slams down, the case jolts, the other button springs up; the light leans
   * toward whoever plays next. */
  pressClock(color: Color): void {
    const st = this.st, other: Color = color === 'w' ? 'b' : 'w'
    if (!this.clocked) { this.leanTo(other); return }
    gsap.killTweensOf(st.buttons)
    if (st.reduced) { st.buttons[color] = 0.11; st.buttons[other] = 0 }
    else {
      gsap.to(st.buttons, { [color]: 0.13, duration: 0.05, ease: 'power4.in' })
      gsap.to(st.buttons, { [color]: 0.11, duration: 0.12, delay: 0.05, ease: 'power2.out' })
      gsap.to(st.buttons, { [other]: 0, duration: 0.22, delay: 0.04, ease: 'back.out(3)' })
      st.ck.side = color
      gsap.fromTo(st.ck, { hit: 1 }, { hit: 0, duration: 0.55, delay: 0.04, ease: 'power2.out' })
      if (!st.phone) this.dust(CLOCK_AT.x + (color === this.me ? 0.8 : -0.8), CLOCK_AT.z - 0.5, 6, TABLE, [0.5, 0.42, 0.34])
    }
    this.leanTo(other)
    this.later(() => SFX.clock(), 40)
  }
  leanTo(color: Color): void {
    gsap.to(this.st.lamp, { lean: color === this.me ? 3.5 : 4.5, duration: this.st.reduced ? 0 : 1.6, ease: 'sine.inOut' })
  }

  /* ---------------------------------------------------------------- moving pieces */
  /** Lift, travel and land; the timeline ends on the landing. */
  travel(p: ScenePiece, to: [number, number], opts: { silent?: boolean; hard?: number } = {}): gsap.core.Timeline {
    const tl = gsap.timeline()
    const fx = to[0] + 0.5, fz = to[1] + 0.5
    const dist = Math.hypot(fx - p.x, fz - p.z)
    const mat = p.color === 'w' ? 0 : 1
    if (this.st.reduced) { tl.to(p, { x: fx, z: fz, duration: 0.12 }); tl.call(() => { p.f = to[0]; p.r = to[1]; SFX.land(mat, 0.7) }); return tl }
    const knight = p.type === 'knight'
    const peak = (knight ? 0.95 : 0.42) + dist * 0.05
    const dur = (knight ? 0.46 : 0.30) + dist * 0.045
    const hard = opts.hard ?? 1
    tl.call(() => SFX.lift())
    tl.to(p, { sx: 1.06, sy: 0.93, duration: 0.07, ease: 'power2.out' })
    tl.to(p, { sx: 0.96, sy: 1.06, y: 0.12, duration: 0.08, ease: 'power2.out' })
    tl.to(p, { x: fx, z: fz, duration: dur, ease: 'power1.inOut' }, '>')
    tl.to(p, { y: peak, duration: dur * 0.5, ease: 'power2.out' }, '<')
    tl.to(p, { y: 0, duration: dur * 0.5, ease: 'power2.in' }, '>')
    tl.to(p, { sx: 1, sy: 1, duration: dur, ease: 'power1.inOut' }, '<-' + dur * 0.5)
    tl.call(() => {
      p.f = to[0]; p.r = to[1]
      if (!opts.silent) { SFX.land(mat, hard); this.dust(fx, fz, hard > 1.2 ? 22 : 12, 0); this.shake(0.07 * hard) }
    })
    tl.to(p, { sx: 1.10, sy: 0.88, duration: 0.05, ease: 'power3.out' })
    tl.to(p, { sx: 1, sy: 1, duration: 0.22, ease: 'back.out(2.2)' })
    return tl
  }

  /** A captured piece springs up and spins onto the capturer's tray. */
  flyToTray(victim: ScenePiece, capColor: Color): gsap.core.Timeline {
    const tl = gsap.timeline()
    const l = this.addLying(victim.type, victim.color, false)
    victim.state = 'flying'
    if (this.st.reduced) { victim.state = 'gone'; this.arrive(l); return tl }
    tl.to(victim, { y: 1.6, duration: 0.32, ease: 'power2.out' })
    tl.to(victim, { rot: (capColor === this.me ? -1 : 1) * Math.PI * 3.5, duration: 0.85, ease: 'power1.inOut' }, 0)
    tl.to(victim, { x: l.x, z: l.z, duration: 0.85, ease: 'power2.inOut' }, 0)
    tl.to(victim, { y: TABLE + 0.1, duration: 0.53, ease: 'power2.in' }, 0.32)
    tl.to(victim, { sx: 0.82, sy: 0.82, duration: 0.85 }, 0)
    tl.call(() => {
      victim.state = 'gone'; this.arrive(l)
      if (capColor === this.me) { this.sparks(l.x, TABLE + 0.2, l.z, 22, GOLD, 2.6, 0.7); this.glint(l.x, TABLE + 0.3, l.z, 0.22, 0.5); SFX.tick(0) }
      SFX.land(victim.color === 'w' ? 0 : 1, 0.6)
    })
    if (capColor === this.me) for (let i = 0; i < 8; i++) {
      tl.call(() => this.spawn({ x: victim.x, y: victim.y + 0.4, z: victim.z, vx: rnd(-0.3, 0.3), vy: rnd(-0.2, 0.3), vz: rnd(-0.2, 0.2), life: 0.5, size: 0.018, col: [3, 2.3, 1, 1], kind: 2 }), [], 0.1 * i)
    }
    return tl
  }

  /* ---------------------------------------------------------------- words over the table */
  stamp(text: string, wx: number, wy: number, wz: number, opts: { screen?: boolean; letters?: boolean; hold?: number; cls?: string } = {}): gsap.core.Timeline {
    const L = this.st.layout
    const [X, Y] = opts.screen && L ? [L.W / 2, L.H / 2 - 20] : this.pxOf(wx, wy, wz)
    const s = el('div', 'chess-stamp ' + (opts.cls ?? ''))
    s.style.left = X + 'px'; s.style.top = Y + 'px'
    if (opts.letters) for (const c of text) { const span = document.createElement('span'); span.textContent = c === ' ' ? ' ' : c; s.appendChild(span) }
    else s.textContent = text
    this.stamps.appendChild(s)
    const tl = gsap.timeline({ onComplete: () => s.remove() })
    const hold = opts.hold ?? 1.0
    if (this.st.reduced) { tl.set(s, { opacity: 1 }).to(s, { opacity: 0, duration: 0.3, delay: hold }); return tl }
    if (opts.letters) {
      const sp = s.querySelectorAll('span')
      tl.set(s, { opacity: 1 })
      tl.fromTo(sp, { y: -80, scale: 2.4, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.32, ease: 'power4.in', stagger: 0.09 })
      sp.forEach((_, i) => tl.call(() => { SFX.stamp(); this.shake(0.12) }, [], 0.32 + i * 0.09 - 0.02))
    } else {
      tl.fromTo(s, { scale: 2.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.22, ease: 'power4.in' })
    }
    tl.to(s, { opacity: 0, y: -16, duration: 0.45, delay: hold, ease: 'power2.in' })
    return tl
  }

  /* ---------------------------------------------------------------- input */
  private onDown = (e: PointerEvent): void => {
    const target = e.target as HTMLElement | null
    if (target && target !== this.hud.canvas && !target.classList.contains('chess-overlay')) return
    const st = this.st, rect = this.hud.stage.getBoundingClientRect()
    const X = e.clientX - rect.left, Y = e.clientY - rect.top
    // the square decides: the piece standing on the touched square is the one taken, even when the
    // head of a taller piece behind is drawn over it; a piece's image only counts over an empty square
    const [bx, bz] = this.pxToBoard(X, Y)
    const onBoard = bx >= 0 && bx < 8 && bz >= 0 && bz < 8
    const fq: [number, number] | null = onBoard ? [Math.floor(bx), Math.floor(bz)] : null
    const occ = fq ? this.at(fq[0], fq[1]) : undefined
    if (st.pick.on) {
      const lit = (q: ScenePiece) => st.pick.lit.has(q.f + ':' + q.r)
      const p = fq && st.pick.lit.has(fq.join(':')) ? undefined : this.pickPiece(X, Y, lit)
      this.hud.tap(p ? [p.f, p.r] : fq)
      return
    }
    if (st.sel && fq && st.legal.some((m) => m.f === fq[0] && m.r === fq[1])) { this.hud.tap(fq); return }
    let p = occ && this.pickable(occ) ? occ : undefined
    if (!p && !occ) p = this.pickPiece(X, Y)
    if (p) {
      const wasSel = p === st.sel
      if (!wasSel) this.hud.tap([p.f, p.r])
      if (st.sel === p) { this.drag = { p, X, Y, moved: false, wasSel }; this.hud.stage.setPointerCapture(e.pointerId) }
      return
    }
    // a near miss beside a legal square, on empty board or off its edge
    if (st.sel && st.legal.length && !occ) {
      let best: [number, number] | null = null, bd = 0.6
      for (const m of st.legal) { const d = Math.hypot(m.f + 0.5 - bx, (m.r + 0.5 - bz) * camera.SE); if (d < bd) { bd = d; best = [m.f, m.r] } }
      if (best) { this.hud.tap(best); return }
    }
    this.hud.tap(fq)
  }
  private onMove = (e: PointerEvent): void => {
    const d = this.drag
    if (!d || !this.st.layout) return
    const rect = this.hud.stage.getBoundingClientRect(), X = e.clientX - rect.left, Y = e.clientY - rect.top
    if (!d.moved && Math.hypot(X - d.X, Y - d.Y) < 6) return
    d.moved = true
    const [bx, bz] = this.pxToBoard(X, Y + this.st.layout.S * 0.35)
    gsap.killTweensOf(d.p, 'x,z,y')
    d.p.x = bx; d.p.z = bz; d.p.y = 0.35
  }
  private onUp = (): void => {
    const d = this.drag
    if (!d) return
    this.drag = null
    if (!d.moved) { if (d.wasSel) this.hud.tap([d.p.f, d.p.r]); return } // a second tap puts it down
    const f = Math.floor(d.p.x), r = Math.floor(d.p.z)
    const legal = this.st.legal.some((m) => m.f === f && m.r === r)
    if (legal) { d.p.x = f + 0.5; d.p.z = r + 0.5; this.hud.drop(d.p, [f, r]) }
    else { gsap.to(d.p, { x: d.p.f + 0.5, z: d.p.r + 0.5, y: 0.1, duration: 0.25, ease: 'power2.out' }); this.hud.drop(d.p, null) }
  }
  private bindInput(): void {
    const s = this.hud.stage
    s.addEventListener('pointerdown', this.onDown)
    s.addEventListener('pointermove', this.onMove)
    s.addEventListener('pointerup', this.onUp)
    s.addEventListener('pointercancel', this.onUp)
  }
  private unbindInput(): void {
    const s = this.hud.stage
    s.removeEventListener('pointerdown', this.onDown)
    s.removeEventListener('pointermove', this.onMove)
    s.removeEventListener('pointerup', this.onUp)
    s.removeEventListener('pointercancel', this.onUp)
  }
  /** The piece under the pointer by its sprite, front-most first, among those that `may` be taken (only
   * where its image hangs over a square that is not one of them). */
  private pickPiece(X: number, Y: number, may = this.pickable): ScenePiece | undefined {
    const L = this.st.layout
    if (!L) return undefined
    const cands = this.st.pieces.filter((p) => p.state === 'board' && p.alpha > 0.5 && may(p)).sort((a, b) => a.z - b.z)
    for (const p of cands) {
      const spr = this.pieceSprite(p)
      const S = L.S * this.st.cam.zoom
      const [ax, ay] = this.pxOf(p.x, p.y, p.z)
      const sx = ((X - ax) / S) * spr.scale + spr.ax, sy = ((Y - ay) / S) * spr.scale + spr.ay
      if (sx < 0 || sy < 0 || sx >= spr.w || sy >= spr.h) continue
      if (spr.t0[(Math.floor(sy) * spr.w + Math.floor(sx)) * 4 + 3]! > 120) return p
    }
    return undefined
  }

  /** Selects a piece (it lifts) or puts the selected one down. */
  select(p: ScenePiece | null, legal: SceneState['legal'] = []): void {
    const st = this.st
    if (st.sel && st.sel !== p) gsap.to(st.sel, { y: 0, lift: 0, duration: 0.15 })
    st.sel = p; st.legal = p ? legal : []
    if (p) { gsap.to(p, { y: 0.10, lift: 0.12, duration: 0.18, ease: 'power2.out' }); SFX.lift() }
    this.hud.selected(p ? [p.f, p.r] : null, st.legal.map((m) => [m.f, m.r]))
  }
  /** A piece the Ice holds shudders when touched. */
  refuse(p: ScenePiece): void {
    SFX.thud(0)
    if (!this.st.reduced) gsap.fromTo(p, { dx: 0.04 }, { dx: 0, duration: 0.45, ease: 'elastic.out(1, 0.3)' })
  }
}

export function fmtClock(s: number): string {
  s = Math.max(0, s)
  if (s < 20) return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') + ',' + Math.floor((s * 10) % 10)
  return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0')
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath()
}

function el(tag: string, cls: string): HTMLElement {
  const e = document.createElement(tag)
  e.className = cls
  return e
}

/** The scene's own words (the book is drawn on a canvas, outside React). Set by the table. */
let translate: (key: string, vars?: Record<string, unknown>) => string = (key) => key
export function setSceneTranslator(fn: (key: string, vars?: Record<string, unknown>) => string): void { translate = fn }
function t(key: string, vars?: Record<string, unknown>): string { return translate(key, vars) }

export type { Particle }
