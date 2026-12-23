/** The 21's table scene: the kit's world laid out for the phone, seen from straight above, the
 * renderer it draws with, and the loop's step. `snap` places a server view at rest; the controller
 * (sync.ts, Task 5) stages the changes between views. */

import type { BlackjackView } from '../../../net/protocol'
import { burst, rnd, updateFlyers, updateLeaves, updateParts } from '../../kit/scene/effects'
import type { RendererLike } from '../../kit/scene/standin'
import { createWorld, type World } from '../../kit/scene/world'
import { updateTosses } from './bets'
import { handPoses, lookAfter, panelAt } from './hand'
import { frameOf, TRAY_CHIP } from './build'
import { LABEL, monogram, paintDial, paintMark, paintPlate, toneOf, TONES, type Words } from './labels'
import { CARD_L, CARD_W, compose, type Layout, plateK, TABLE_A, TABLE_EXP, type TrayDen } from './layout'
import { arcRules, modelOf, type SeatInfo, type TableModel } from './model'
import { chaosKey, createTable, flagLiftAt, handKey, layoutWorld, pickPose, placeModel, STAKE_KEY, type Table21 } from './place'
import { EXTRA_RULES, paintPrint, type PrintLines, printLines, type PrintMarks, type PrintRules } from './print'
import { CHIP_R, PLATE_W } from '../../kit/render/mesh'

export interface SceneOptions {
  renderer: RendererLike
  words: Words
  reduced: boolean
}

/** Something on the table a finger or a key can pick. */
export type KeyTarget =
  | { kind: 'tray'; den: TrayDen }
  | { kind: 'circle' }
  | { kind: 'myCards'; hand: number }
  | { kind: 'chaos'; index: number }
  | { kind: 'chaosHand' }
  | { kind: 'seat'; seat: number }
  | { kind: 'stake' }

/** The smallest side of a touch target, in CSS px. */
const TOUCH = 44

export class BlackjackScene {
  readonly world: World
  readonly renderer: RendererLike
  private readonly o: SceneOptions
  private stage = { w: 390, h: 844, dpr: 1 }
  private state: Table21 | null = null
  /** The lines and marks printed on the felt now, and the size they were painted for (`base`: all of
   * it but the marks that follow my hands). */
  private printed: { key: string; base: string; extra: number; lines: PrintLines; spans: [number, number, number] } | null = null

  constructor(o: SceneOptions) {
    this.o = o
    this.renderer = o.renderer
    this.world = createWorld({ phone: true, reduced: o.reduced })
    this.renderer.topDown = true
    this.renderer.onRestored = () => { const t = this.state; if (t) for (let i = 0; i < LABEL.myHand + 4; i++) t.dirty.add(i); this.render() }
  }

  /** The table as it lies now (null before the first view). */
  get table(): Table21 | null { return this.state }
  get layout(): Layout | null { return this.state?.layout ?? null }
  get model(): TableModel | null { return this.state?.model ?? null }
  get words(): Words { return this.o.words }
  /** The three lines printed on the felt, and the angle each spans along its arc. */
  get print(): { lines: PrintLines; spans: [number, number, number] } | null { return this.printed }

  resize(w: number, h: number, dpr: number): void {
    this.stage = { w, h, dpr }
    this.renderer.resize(w, h, dpr)
    const t = this.state
    if (t) this.place(t.model)
  }

  /** Places a server view at rest, exactly as it says; `seat` is mine (null: a spectator). */
  snap(view: BlackjackView, seat: number | null, seats: readonly SeatInfo[]): void {
    this.place(modelOf(view, seat, seats))
  }

  private place(m: TableModel): void {
    const w = this.world
    const old = this.state
    const c = compose({ w: this.stage.w, h: this.stage.h }, m.n, m.me)
    const t = old ?? createTable(c, m)
    const moved = !old || old.layout.seats !== c.seats || old.layout.me !== c.me || old.layout.size.w !== c.size.w || old.layout.size.h !== c.size.h
    if (old) Object.assign(t, lookAfter(t, old.model, m))
    t.layout = c
    t.model = m
    this.state = t
    if (moved) {
      layoutWorld(w, c)
      this.renderer.setTable({ a: TABLE_A, b: c.B, exp: TABLE_EXP })
      Object.assign(this.renderer.camera, { cx: 0, cy: 0, scale: c.scale, elev: 90 })
      for (let i = 0; i < LABEL.myHand + 4; i++) t.dirty.add(i)
    }
    placeModel(w, t, this.o.words)
    this.setPrint(printLines(m.target, m.threshold, m.drunk, arcRules(m), this.o.words.print, m.ownTurn), false, m.rules, m.marks)
    this.drawLabels()
  }

  /** Prints the felt's lines and my circle's marks under the rules the caller tells (the staging's
   * model runs ahead of the scene's); `burn` keeps the old print to burn it into the new one (the caller
   * runs `renderer.printMix`). The sheet is painted again only when something on it or the table's size
   * changes. A change of the marks alone (a dot lit) never burns; a free split's small circle coming
   * or going does, like a change of the rules. */
  setPrint(lines: PrintLines, burn: boolean, rules: PrintRules, marks: PrintMarks): boolean {
    const c = this.state?.layout
    if (!c) return false
    const ruled = EXTRA_RULES.filter((r) => rules[r]).join(',')
    const base = `${c.size.w}x${c.size.h}|${c.seats}|${c.besideBox}|${lines.map((l) => `${l.ink}:${l.text}`).join('|')}|${ruled}`
    const key = `${base}|${marks.extraHands}:${marks.fiveLit}:${marks.gala === null ? '' : `${marks.gala}/${marks.hands}`}`
    const was = this.printed
    if (was?.key === key) return false
    const sheet = paintPrint(lines, c, this.o.words.print, rules, marks)
    const news = was !== null && (was.base !== base || marks.extraHands !== was.extra)
    this.renderer.setPrint(sheet.canvas, sheet.rect, burn && news && !this.o.reduced)
    this.printed = { key, base, extra: marks.extraHands, lines, spans: sheet.spans }
    return true
  }

  /** Engraves each label whose words changed: the seats' tags and medallions, the crupiê's plate and
   * its medallion (the house's C, or the dial), my split's plates. */
  drawLabels(): void {
    const t = this.state, w = this.world
    if (!t || !t.dirty.size) return
    const dirty = [...t.dirty]
    t.dirty.clear()
    for (const i of dirty) {
      const sg = w.signs[i]
      if (!sg) continue
      this.renderer.paintLabels((ctx) => paintPlate(ctx, i, sg.name, sg.say ?? sg.sub, sg.chaos))
      if (i === LABEL.house) {
        if (t.dial.on) this.renderer.paintLabels((ctx) => paintDial(ctx, i, t.dial.text))
        else this.renderer.drawMedal(i, 'C', TONES.house!)
      } else if (i < LABEL.house) {
        const s = t.model.seats[i], played = t.marks[i] ?? []
        if (played.length) this.renderer.paintLabels((ctx) => paintMark(ctx, i, played.at(-1)!, played.length - 1))
        else if (s) this.renderer.drawMedal(i, monogram(s.name), toneOf(s.style))
      }
    }
  }

  /** Where a target shows on screen, in CSS px of the stage (for the key targets over the canvas);
   * null when it is not on the table now. Never smaller than a touch target. */
  screenRect(target: KeyTarget): DOMRect | null {
    const t = this.state, w = this.world, R = this.renderer
    if (!t) return null
    const c = t.layout
    const around = (x0: number, z0: number, x1: number, z1: number): DOMRect => {
      const [ax, ay] = R.toScreen(x0, 0, z1), [bx, by] = R.toScreen(x1, 0, z0)
      const cx = (ax + bx) / 2, cy = (ay + by) / 2, hw = Math.max(TOUCH, bx - ax) / 2, hh = Math.max(TOUCH, by - ay) / 2
      return new DOMRect(cx - hw, cy - hh, hw * 2, hh * 2)
    }
    if (target.kind === 'tray') {
      const tr = t.tray.find((x) => x.den === target.den)
      if (!tr || !tr.n) return null
      const r = CHIP_R * TRAY_CHIP
      const rect = around(tr.p[0] - r, tr.p[1] - r, tr.p[0] + r, tr.p[1] + r)
      // the tray lies on the rail at the screen's foot: its target stays on the screen
      const over = rect.bottom - this.stage.h
      return over > 0 ? new DOMRect(rect.x, rect.y - over, rect.width, rect.height) : rect
    }
    if (target.kind === 'circle') {
      if (t.model.spectator) return null
      const [x, z] = c.my.circle, r = c.ring
      return around(x - r, z - r, x + r, z + r)
    }
    if (target.kind === 'seat') {
      // another player's tag and medallion, while the medallion shows a card they played
      const place = c.placeOf(target.seat), g = c.places[place]
      if (!g || !t.marks[place]?.length) return null
      const k = this.plateScale, w0 = (PLATE_W * k * g.pk) / 2, r = 0.405 * k * 0.56
      return around(Math.min(g.tag[0] - w0, g.medal[0] - r), g.tag[1] - r, Math.max(g.tag[0] + w0, g.medal[0] + r), g.tag[1] + r)
    }
    const keys = target.kind === 'stake' ? [STAKE_KEY] : target.kind === 'myCards'
      ? (t.model.seats[0]?.hands[target.hand]?.cards ?? []).map((_, k) => handKey(t.model.me, target.hand, k))
      : target.kind === 'chaosHand' ? t.model.myChaos.map((_, k) => chaosKey(k)).filter((_, k) => k !== t.picked)
        : target.index < t.model.myChaos.length ? [chaosKey(target.index)] : []
    // my chaos cards take a tap where they come to lie: they are asked for as they start to slide
    const lies = new Map(t.model.ownTurn ? handPoses(c, t.model, t).map((pose, k) => [chaosKey(k), pose]) : [])
    const cards = keys.filter((key) => w.cards.get(key)?.vis).map((key) => lies.get(key) ?? w.cards.get(key)!)
    if (!cards.length) return null
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (const { p, s } of cards) {
      const hw = (CARD_W * s) / 2, hl = (CARD_L * s) / 2
      x0 = Math.min(x0, p[0] - hw); x1 = Math.max(x1, p[0] + hw); z0 = Math.min(z0, p[2] - hl); z1 = Math.max(z1, p[2] + hl)
    }
    return around(x0, z0, x1, z1)
  }

  /** Where a finger taps the white flag on the screen (its cloth), in CSS px of the stage; null while it does not stand. */
  flagPoint(): [number, number] | null {
    const t = this.state
    if (!t || t.objects.flag <= 0.5) return null
    const [x, z] = t.layout.objects.flag
    return this.renderer.toScreen(x - 0.2, 0, z - 0.12)
  }

  /** Whether a point of the screen is on the white flag (within 30 px of its cloth). */
  overFlag(x: number, y: number): boolean {
    const p = this.flagPoint()
    return p !== null && Math.hypot(x - p[0], y - p[1]) < 30
  }

  /** Whether a point of the screen (CSS px of the stage) is over my circle (a finger's reach). */
  overCircle(x: number, y: number): boolean {
    const c = this.state?.layout
    if (!c) return false
    const [sx, sy] = this.renderer.toScreen(c.my.circle[0], 0, c.my.circle[1])
    return Math.hypot(x - sx, y - sy) < Math.max(34, c.ring * this.renderer.camera.scale)
  }

  /** Whether a point of the screen (CSS px of the stage) is over the cards of my hand in turn (my first
   * while none of mine is): where a swipe stands, and where my pile let go splits. */
  overMyHand(x: number, y: number): boolean {
    const turn = this.state?.model.turn
    const r = this.screenRect({ kind: 'myCards', hand: turn?.place === 0 ? turn.hand : 0 })
    return r !== null && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
  }

  /** Where the lifted chaos card's lower edge shows on the screen, in CSS px (its panel sits under it). */
  pickBottom(): number | null {
    const c = this.state?.layout
    if (!c) return null
    const pose = pickPose(c)
    return this.renderer.toScreen(0, 0, pose.p[2] - (CARD_L * pose.s) / 2)[1]
  }

  /** Where the panel beside the chaos card I read stands, in CSS px of the stage. */
  readPanel(): { left?: number; top?: number; bottom?: number } | null {
    const t = this.state
    return t ? panelAt(t.layout, t.model.seats[0]?.hands.length ?? 0, t.ask !== null) : null
  }

  /** Moves the world on by dt seconds: the lamp eases to whoever acts and to its colour, the shake decays. */
  step(dt: number): void {
    const w = this.world
    // the first frame's stamp can come before the loop's start: time never runs backwards
    const d = Math.max(0, dt) * w.timeScale
    w.time += d
    const L = w.lamp, k = 1 - Math.exp(-d * 7)
    L.x += (L.tx - L.x) * k
    L.z += (L.tz - L.z) * k
    L.i += (L.ti - L.i) * (1 - Math.exp(-d * 3))
    const kc = 1 - Math.exp(-d * 2)
    for (let i = 0; i < 3; i++) L.col[i] = L.col[i]! + (L.tcol[i]! - L.col[i]!) * kc
    // while my bet is open its chips lie on the bottom strip: the vignette leaves it alone
    w.fx.vigLow += ((this.state?.model.betting ? 1 : 0) - w.fx.vigLow) * (w.reduced ? 1 : 1 - Math.exp(-d * 6))
    // the white flag waves, and stands up, as long as it was told to
    const O = this.state?.objects
    if (O) {
      O.flagWave = Math.max(0, O.flagWave - d)
      O.flagUp = Math.max(0, O.flagUp - d)
      O.flagLift = flagLiftAt(O.flagUp)
    }
    w.fx.trauma = Math.max(0, w.fx.trauma - d * 1.6)
    updateFlyers(w, d)
    if (this.state) updateTosses(w, this.state, d)
    updateLeaves(w, d)
    updateParts(w, d)
    this.smoke(d)
  }

  private smokeT = 0
  private sparkT = 0
  /** While the cursed card lasts the shoe smokes: thin wisps from its mouth, lit in mint, and a mint spark now and then. */
  private smoke(d: number): void {
    const t = this.state, w = this.world
    if (!t?.curse || w.reduced || d <= 0) return
    const c = t.layout
    this.smokeT -= d
    this.sparkT -= d
    if (this.smokeT < 0) {
      this.smokeT = 0.08
      w.parts.push({
        x: c.shoe[0] + 0.1 + rnd(w, -0.05, 0.05), y: 0.4, z: c.shoe[1] + 0.12 + rnd(w, -0.04, 0.04), vx: rnd(w, -0.06, 0.1), vy: rnd(w, 0.15, 0.25), vz: rnd(w, 0.12, 0.3),
        g: -0.02, drag: 0.1, life: rnd(w, 2.6, 3.6), age: 0, size: 0.05, grow: 0.08, col: [0.75, 0, 0], kind: 5, seed: rnd(w, 0, 30), mintK: 0.7,
      })
    }
    if (this.sparkT < 0) {
      this.sparkT = rnd(w, 0.35, 0.8)
      burst(w, [c.shoe[0] + rnd(w, -0.15, 0.15), 0.35, c.shoe[1]], 1, 'mint', { sp0: 0.05, sp1: 0.3, up0: 0.3, up1: 0.8, l0: 0.8, l1: 1.4 })
    }
  }

  render(): void {
    const t = this.state
    if (!t) return
    this.drawLabels()
    this.renderer.frame(frameOf(this.world, t, this.renderer.camera))
  }

  /** One turn of the loop: a step, then a frame. */
  frame(dt: number): void {
    this.step(dt)
    this.render()
  }

  /** The plate size the table draws at (the fit reads it). */
  get plateScale(): number { return plateK(this.world.camBase.scale) }

  dispose(): void {
    this.renderer.onRestored = null
    this.renderer.dispose()
  }
}
