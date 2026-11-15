/** What a table's scene needs of a renderer, and a stand-in for the tests that draws nothing: it has
 * only the camera's math, keeps the plates as text and counts the frames. */

import type { Frame, PrintRect, Stamp, TableShape } from '../render/frame'
import type { Vec2, Vec3 } from '../render/math'
import type { Camera } from '../render/Renderer'

/** What the scene needs of a renderer (the WebGL one, or the tests' stand-in). */
export interface RendererLike {
  camera: Camera
  light: boolean
  topDown: boolean
  printMix: number
  size: { w: number; h: number; dpr: number }
  onRestored: (() => void) | null
  setPrint(canvas: HTMLCanvasElement, rect: PrintRect, burn: boolean): void
  resize(w: number, h: number, dpr: number): void
  setTable(shape: TableShape): void
  frame(f: Frame): void
  toScreen(x: number, y: number, z: number): Vec2
  toWorld(px: number, py: number, h?: number): Vec3
  stampTexture(text: string, opts?: { size?: number; spread?: number }): Stamp
  drawPlate(i: number, name: string, sub: string, nChaos?: number): void
  drawMedal(i: number, letter: string, tone: [string, string]): void
  paintLabels(paint: (ctx: CanvasRenderingContext2D) => void): void
  dispose(): void
}

/** A renderer that draws nothing: the camera math, the plates as text, the frames counted. */
export class StubRenderer implements RendererLike {
  camera: Camera = { cx: 0, cy: 0, scale: 100, roll: 0, shakeX: 0, shakeY: 0, elev: 45 }
  light = false
  topDown = false
  printMix = 1
  /** The prints set, in order: where each lies and whether it burned in. */
  prints: { rect: PrintRect; burn: boolean }[] = []
  size = { w: 1, h: 1, dpr: 1 }
  onRestored: (() => void) | null = null
  frames: Frame[] = []
  plates = new Map<number, { name: string; sub: string; chaos: number }>()
  keepFrames = false
  resize(w: number, h: number, dpr: number): void { this.size = { w, h, dpr } }
  setTable(): void {}
  setPrint(_canvas: HTMLCanvasElement, rect: PrintRect, burn: boolean): void {
    this.prints.push({ rect, burn })
    this.printMix = burn && this.prints.length > 1 ? 0 : 1
  }
  frame(f: Frame): void { if (this.keepFrames) this.frames.push(f) }
  toScreen(x: number, y: number, z: number): Vec2 {
    const c = this.camera, S = Math.sin((c.elev * Math.PI) / 180), C = Math.cos((c.elev * Math.PI) / 180)
    return [this.size.w / 2 + (x - c.cx) * c.scale, this.size.h / 2 - (z * S + y * C - c.cy) * c.scale]
  }
  toWorld(px: number, py: number, h = 0): Vec3 {
    const c = this.camera, S = Math.sin((c.elev * Math.PI) / 180), C = Math.cos((c.elev * Math.PI) / 180)
    const sx = (px - this.size.w / 2) / c.scale + c.cx, sy = -(py - this.size.h / 2) / c.scale + c.cy
    return [sx, h, (sy - h * C) / S]
  }
  stampTexture(text: string): Stamp { return { aspect: Math.max(1, text.length * 0.6), dispose: () => undefined } }
  drawPlate(i: number, name: string, sub: string, nChaos = 0): void { this.plates.set(i, { name, sub, chaos: nChaos }) }
  drawMedal(): void {}
  paintLabels(): void {}
  dispose(): void {}
}
