/** The felt's printing: the crupiê's box, my circle, and two arcs with the round's rule, as the view
 * gives it (spec §5.3). What an event changed prints in mint, the rest in gold. The sheet is a canvas
 * the renderer lays over the felt: its red is the gold ink, its green the mint letters. */

import type { PrintRect } from '../../kit/render/frame'
import type { Vec2 } from '../../kit/render/math'
import { type Arc, type Layout, TABLE_A } from './layout'

export type DrunkVariant = 'hit_to_18' | 'stand_on_15'
export interface PrintLine { text: string; ink: 'gold' | 'mint' }

/** The printed words, from i18n. */
export interface PrintWords {
  /** "BLACKJACK PAGA 3 PARA 2" */
  natural: string
  /** A lower target: "19 EM DUAS PAGA 3 PARA 2". */
  twoCards(target: number): string
  /** A higher target has no natural: "ALVO 25 · SEM BLACKJACK". */
  noNatural(target: number): string
  /** "O DEALER PARA EM 17" */
  stands(threshold: number): string
  /** The drunk dealer: "O DEALER PEDE ATÉ 18", "O DEALER PARA NO 15". */
  drunkHits(threshold: number): string
  drunkStands(threshold: number): string
  /** The box's word: "CRUPIÊ". */
  box: string
}

/** The two printed lines of a round: the natural's, then the dealer's. */
export function printLines(target: number, threshold: number, drunk: DrunkVariant | null, words: PrintWords): [PrintLine, PrintLine] {
  const first: PrintLine = target === 21
    ? { text: words.natural, ink: 'gold' }
    : { text: target < 21 ? words.twoCards(target) : words.noNatural(target), ink: 'mint' }
  const second: PrintLine = drunk === 'hit_to_18' ? { text: words.drunkHits(threshold), ink: 'mint' }
    : drunk === 'stand_on_15' ? { text: words.drunkStands(threshold), ink: 'mint' }
    : { text: words.stands(threshold), ink: target === 21 ? 'gold' : 'mint' }
  return [first, second]
}

/** The widest a line may open along its arc, in radians: it never runs under the seats at the sides. */
const MAX_SPAN = 0.95

export interface ArcFit {
  /** The letters' size after shrinking to fit. */
  size: number
  /** The angle the line spans. */
  span: number
  /** Each letter's middle and its turn. */
  letters: { ch: string; x: number; z: number; rot: number }[]
}

/** A line laid along an arc that bows toward me, letter by letter; a longer rule shrinks to the widest span. */
export function arcFit(text: string, arc: Arc, measure: (ch: string, size: number) => number): ArcFit {
  const chars = [...text]
  let size = arc.size
  const widths = () => chars.map((ch) => measure(ch, size) + size * 0.16)
  let ws = widths(), total = ws.reduce((m, w) => m + w, 0)
  if (total / arc.r > MAX_SPAN) {
    size *= MAX_SPAN / (total / arc.r)
    ws = widths()
    total = ws.reduce((m, w) => m + w, 0)
  }
  let ang = -Math.PI / 2 - total / arc.r / 2
  const letters = chars.map((ch, i) => {
    const w = ws[i]!, at = ang + w / arc.r / 2
    ang += w / arc.r
    return { ch, x: arc.c[0] + Math.cos(at) * arc.r, z: arc.c[1] + Math.sin(at) * arc.r, rot: at + Math.PI / 2 }
  })
  return { size, span: total / arc.r, letters }
}

/** Points along a printed line (for the embers of a line that burns). */
export function arcPoints(arc: Arc, span: number, n = 14): Vec2[] {
  return Array.from({ length: n }, (_, k) => {
    const at = -Math.PI / 2 - span / 2 + (span * (k + 0.5)) / n
    return [arc.c[0] + Math.cos(at) * arc.r, arc.c[1] + Math.sin(at) * arc.r] as Vec2
  })
}

export interface PrintSheet {
  canvas: HTMLCanvasElement
  rect: PrintRect
  /** The angle each of the two lines spans. */
  spans: [number, number]
}

const FONT = "'Limelight', 'Josefin Sans', Georgia, serif"
/** Canvas px per world unit. */
const K = 260

/** Paints the sheet for a layout: the two lines along their arcs, my circle, the crupiê's box and its
 * word. Without a 2D canvas (tests) the sheet is blank and the spans are estimated. */
export function paintPrint(lines: [PrintLine, PrintLine], c: Layout, words: PrintWords): PrintSheet {
  const a = TABLE_A + 0.1, b = c.B + 0.1
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(2 * a * K)
  canvas.height = Math.round(2 * b * K)
  const rect: PrintRect = [-a, -b, 2 * a, 2 * b]
  let g: CanvasRenderingContext2D | null = null
  try { g = canvas.getContext('2d') } catch { /* no 2D canvas */ }
  if (!g) {
    const est = (ch: string, size: number) => (ch === ' ' ? 0.3 : 0.62) * size
    return { canvas, rect, spans: [arcFit(lines[0].text, c.arcs[0], est).span, arcFit(lines[1].text, c.arcs[1], est).span] }
  }
  const ctx = g
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(K, 0, 0, -K, a * K, b * K) // world x to the right, z up
  const ink = (kind: PrintLine['ink']) => (kind === 'mint' ? 'rgb(0,255,0)' : 'rgb(255,0,0)')
  ctx.lineCap = 'round'
  const ring = (x: number, z: number, r: number, w: number) => { ctx.strokeStyle = ink('gold'); ctx.lineWidth = w; ctx.beginPath(); ctx.arc(x, z, r, 0, 2 * Math.PI); ctx.stroke() }
  const text = (str: string, x: number, z: number, size: number, kind: PrintLine['ink'], rot = 0) => {
    ctx.save(); ctx.translate(x, z); ctx.scale(1, -1); ctx.rotate(-rot)
    ctx.fillStyle = ink(kind); ctx.font = `${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(str, 0, 0)
    ctx.restore()
  }
  const measure = (ch: string, size: number) => { ctx.font = `${size}px ${FONT}`; return ctx.measureText(ch).width }
  const spans = lines.map((line, i) => {
    const fit = arcFit(line.text, c.arcs[i]!, measure)
    for (const lt of fit.letters) text(lt.ch, lt.x, lt.z, fit.size, line.ink, lt.rot)
    return fit.span
  }) as [number, number]
  ring(c.my.circle[0], c.my.circle[1], c.ring, 0.04)
  ring(c.my.circle[0], c.my.circle[1], c.ring - 0.07, 0.014)
  const [x0, z0, x1, z1] = c.box
  ctx.strokeStyle = ink('gold'); ctx.lineWidth = 0.03; ctx.beginPath(); ctx.roundRect(x0, z0, x1 - x0, z1 - z0, 0.18); ctx.stroke()
  // the box's word breaks its top line
  ctx.fillStyle = '#000'; ctx.fillRect((x0 + x1) / 2 - 0.72, z1 - 0.2, 1.44, 0.4)
  text(words.box, (x0 + x1) / 2, z1, 0.25, 'gold')
  return { canvas, rect, spans }
}
