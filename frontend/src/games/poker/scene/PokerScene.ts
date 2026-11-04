/** The poker table's scene: the world, its layout for the stage, the renderer it draws with, and
 * the loop. `snap` places a server view at rest; the controller (sync.ts) stages the changes
 * between views. */

import type { PokerView } from '../../../net/protocol'
import type { Frame, Stamp, TableShape } from '../render/frame'
import type { Vec2, Vec3 } from '../render/math'
import type { Camera } from '../render/Renderer'
import { frameOf } from './build'
import { fitCamera, layoutWorld } from './layout'
import { modelOf, type TableModel } from './model'
import { placeModel } from './place'
import { ambient, updateFlyers, updateLeaves, updateParts } from './effects'
import { createWorld, placeOfSeat, type World } from './world'

/** What the scene needs of a renderer (the WebGL one, or the tests' stand-in). */
export interface RendererLike {
  camera: Camera
  light: boolean
  size: { w: number; h: number; dpr: number }
  onRestored: (() => void) | null
  resize(w: number, h: number, dpr: number): void
  setTable(shape: TableShape): void
  frame(f: Frame): void
  toScreen(x: number, y: number, z: number): Vec2
  toWorld(px: number, py: number, h?: number): Vec3
  stampTexture(text: string, opts?: { size?: number; spread?: number }): Stamp
  drawPlate(i: number, name: string, sub: string, nChaos?: number): void
  drawMedal(i: number, letter: string, tone: [string, string]): void
  dispose(): void
}

export interface Insets { top: number; right: number; bottom: number; left: number }

export interface SceneOptions {
  renderer: RendererLike
  phone: boolean
  reduced: boolean
  /** Formats chips for the plates (the player's locale). */
  format(n: number): string
}

/** Something on the table a finger or a key can pick. */
export type Target = { kind: 'board'; k: number } | { kind: 'seat'; seat: number } | { kind: 'chaos'; j: number }

const TONES: [string, string][] = [['#3a2a12', '#120a04'], ['#2b1a2e', '#0d0610'], ['#1f2b22', '#070d09'], ['#2e1a14', '#0f0705'], ['#1a2230', '#06090f'], ['#2a2414', '#0c0a04']]
/** A name's monogram: its first letter after an article ("A Rocha" -> "R"). */
export const monogram = (name: string): string => (name.replace(/^(A|O|As|Os)\s+/u, '').trim()[0] ?? '?').toUpperCase()

export class PokerScene {
  readonly world: World
  readonly renderer: RendererLike
  private readonly o: SceneOptions
  private stage = { w: 1, h: 1, dpr: 1 }
  private hud: Insets = { top: 0, right: 0, bottom: 0, left: 0 }
  private model: TableModel | null = null
  private labels = new Map<number, string>()

  constructor(o: SceneOptions) {
    this.o = o
    this.renderer = o.renderer
    this.world = createWorld({ phone: o.phone, reduced: o.reduced })
    this.renderer.onRestored = () => { this.labels.clear(); this.drawLabels(); this.render() }
  }

  get camera(): Camera { return this.renderer.camera }

  /** The stage's size and the HUD's insets (the desktop camera fits the space they leave). */
  resize(w: number, h: number, dpr: number, hud: Insets): void {
    this.stage = { w, h, dpr }
    this.hud = hud
    this.renderer.resize(w, h, dpr)
    if (this.model) this.layout(this.model.n, true)
  }

  private layout(n: number, force = false): void {
    const w = this.world
    if (!force && w.N === n && w.geo.length === n) return
    layoutWorld(w, n, this.stage)
    this.renderer.setTable({ a: w.A, b: w.B, exp: w.exp })
    fitCamera(w, this.renderer.camera, this.stage, this.hud)
    this.labels.clear()
    if (this.model) placeModel(w, this.model)
  }

  /** Places a server view at rest, exactly as it says. */
  snap(view: PokerView, names: string[]): void {
    this.placeModel(modelOf(view, names))
  }

  placeModel(m: TableModel): void {
    this.model = m
    this.layout(m.n)
    placeModel(this.world, m)
    this.drawLabels()
  }

  /** Engraves each plate whose words changed: the name, the chips (or a word for a while), the chaos backs. */
  drawLabels(): void {
    const m = this.model
    if (!m) return
    this.world.signs.forEach((sg, place) => {
      const s = m.seats[place]
      if (!sg || !s) return
      const sub = sg.say ?? sg.rest ?? (s.eliminated ? '—' : this.o.format(s.chips))
      const key = `${sg.name}|${sub}|${sg.chaos}`
      if (this.labels.get(place) === key) return
      this.labels.set(place, key)
      this.renderer.drawPlate(place, sg.name, sub, sg.chaos)
      this.renderer.drawMedal(place, monogram(sg.name), TONES[s.seat % TONES.length]!)
    })
  }

  /** Where a target shows on screen, in CSS px of the stage (for the key targets over the canvas). */
  screenRect(t: Target): DOMRect | null {
    const w = this.world, R = this.renderer
    const rectAt = (x: number, y: number, z: number, hw: number, hh: number) => {
      const [sx, sy] = R.toScreen(x, y, z)
      return new DOMRect(sx - hw, sy - hh, hw * 2, hh * 2)
    }
    const scale = R.camera.scale
    const S = Math.sin((w.elev * Math.PI) / 180)
    if (t.kind === 'board' || t.kind === 'chaos') {
      const c = w.cards.get(t.kind === 'board' ? `b${t.k}` : `h${t.j}`)
      if (!c?.vis) return null
      return rectAt(c.p[0], c.p[1], c.p[2], 0.31 * c.s * scale, 0.44 * c.s * scale * (c.p[1] > 0.3 ? 1 : S))
    }
    const place = placeOfSeat(w, t.seat)
    const g = w.geo[place]
    if (!g) return null
    return rectAt(g.cards[0], 0, g.cards[1], 0.75 * scale, 0.6 * scale)
  }

  /** Moves the world on by dt seconds (the lamp eases toward its target, the shake decays). */
  step(dt: number): void {
    const w = this.world
    const d = dt * w.timeScale
    w.time += d
    const L = w.lamp, k = 1 - Math.exp(-d * 7)
    L.x += (L.tx - L.x) * k
    L.z += (L.tz - L.z) * k
    L.i += (L.ti - L.i) * (1 - Math.exp(-d * 3))
    for (let c = 0; c < 3; c++) L.col[c] = L.col[c]! + (L.tcol[c]! - L.col[c]!) * (1 - Math.exp(-d * 2))
    w.fx.trauma = Math.max(0, w.fx.trauma - d * 1.6)
    updateFlyers(w, d)
    updateLeaves(w, d)
    updateParts(w, d)
    ambient(w, d, this.renderer.light)
  }

  /** Something still moves (a chip in the air, a leaf, a particle, a word, the shake): the loop keeps drawing. */
  get moving(): boolean {
    const w = this.world
    return w.flyers.length > 0 || w.leaves.length > 0 || w.parts.length > 0 || w.stamps.length > 0 || w.fx.trauma > 0 || w.waves.length > 0
  }

  render(): void {
    this.drawLabels()
    this.renderer.frame(frameOf(this.world, this.renderer.camera, { w: this.stage.w, h: this.stage.h }))
  }

  dispose(): void {
    this.renderer.onRestored = null
    this.renderer.dispose()
  }
}
