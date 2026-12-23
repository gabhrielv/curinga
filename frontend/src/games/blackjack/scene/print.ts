/** The felt's printing: the crupiê's box, my circle, and three arcs with the round's rule, as the view
 * gives it (spec §5.3; DESIGN.md §12): the natural's line, the dealer's, and a third that stays empty
 * until an event adds a rule to the table. What an event changed prints in mint, the rest in gold,
 * and so do the marks an event prints round my circle. The sheet is a canvas the renderer lays over
 * the felt: its red is the gold ink, its green the mint letters. */

import type { PrintRect } from '../../kit/render/frame'
import type { Vec2 } from '../../kit/render/math'
import { type Arc, type Layout, pileBases, TABLE_A } from './layout'

export type DrunkVariant = 'hit_to_18' | 'stand_on_15'
export interface PrintLine { text: string; ink: 'gold' | 'mint' }

/** The printed words, from i18n. */
export interface PrintWords {
  /** "BLACKJACK PAGA 3 PARA 2" */
  natural: string
  /** The Rodada de gala's: "BLACKJACK PAGA 3 PARA 1". */
  naturalGala: string
  /** A lower target: "19 EM DUAS PAGA 3 PARA 2". */
  twoCards(target: number): string
  /** A lower target in the Rodada de gala: "19 EM DUAS PAGA 3 PARA 1". */
  twoCardsGala(target: number): string
  /** A higher target has no natural: "ALVO 25 · SEM BLACKJACK". */
  noNatural(target: number): string
  /** The same under the own-turn rules, where no limit leaves a blackjack. */
  limit(target: number): string
  /** "O DEALER PARA EM 17" */
  stands(threshold: number): string
  /** The drunk dealer: "O DEALER PEDE ATÉ 18", "O DEALER PARA NO 15". */
  drunkHits(threshold: number): string
  drunkStands(threshold: number): string
  /** The rule each event adds on the third arc: its line alone, and its short line when two share it. */
  extra: Record<ExtraRule, [string, string]>
  /** The box's word: "CRUPIÊ". */
  box: string
}

/** The rules the wave's events add to the table that the felt prints, in the third arc's order. */
export const EXTRA_RULES = ['gala', 'surrender', 'freeSplit', 'five'] as const
export type ExtraRule = (typeof EXTRA_RULES)[number]
/** Which of them are on this round. */
export type PrintRules = Record<ExtraRule, boolean>
export const HOUSE_RULES: PrintRules = { gala: false, surrender: false, freeSplit: false, five: false }
/** What my circle shows of my hands: a free split's extra hands (a small circle each), the cards
 * of my hand in play (a five-card rule's dot each), and which of my `hands` a gala was played for (its
 * pile takes the ring; null: none, or the gala of the whole table). */
export interface PrintMarks { extraHands: number; fiveLit: number; gala: number | null; hands: number }
export const NO_MARKS: PrintMarks = { extraHands: 0, fiveLit: 0, gala: null, hands: 0 }

export type PrintLines = [PrintLine, PrintLine, PrintLine]

/** The three printed lines of a round: the natural's, the dealer's, then the rules an event added
 * (one takes its line, two share their short ones; the engine never has more than two active). Under
 * the own-turn rules a limit played in the middle of the round leaves no blackjack to pay. */
export function printLines(target: number, threshold: number, drunk: DrunkVariant | null, rules: PrintRules, words: PrintWords, ownTurn = false): PrintLines {
  const first: PrintLine = target === 21
    ? { text: rules.gala ? words.naturalGala : words.natural, ink: rules.gala ? 'mint' : 'gold' }
    : ownTurn ? { text: words.limit(target), ink: 'mint' }
    : { text: target < 21 ? (rules.gala ? words.twoCardsGala(target) : words.twoCards(target)) : words.noNatural(target), ink: 'mint' }
  const second: PrintLine = drunk === 'hit_to_18' ? { text: words.drunkHits(threshold), ink: 'mint' }
    : drunk === 'stand_on_15' ? { text: words.drunkStands(threshold), ink: 'mint' }
    : { text: words.stands(threshold), ink: target === 21 ? 'gold' : 'mint' }
  const on = EXTRA_RULES.filter((r) => rules[r])
  const third: PrintLine = { text: on.length === 1 ? words.extra[on[0]!][0] : on.map((r) => words.extra[r][1]).join(' · '), ink: 'mint' }
  return [first, second, third]
}

/** A mark printed round my circle: a ring, a filled dot, or a dashed line. */
export type Mark =
  | { kind: 'ring'; x: number; z: number; r: number; w: number; ink: PrintLine['ink'] }
  | { kind: 'dot'; x: number; z: number; r: number; ink: PrintLine['ink'] }
  | { kind: 'dash'; x0: number; z0: number; x1: number; z1: number; w: number; on: number; off: number; ink: PrintLine['ink'] }

/** Where the gala's ring goes: round my whole circle, or once I split round the pile of its hand. */
function galaSpot(c: Layout, rules: PrintRules, marks: PrintMarks): [number, number, number] {
  const h = marks.gala, [x, z] = c.my.circle
  if (h === null || marks.hands < 2) return [x, z, c.ring + 0.09]
  if (h > 0 && rules.freeSplit) return [...c.mini[h - 1]!, c.miniR + 0.05]
  return [...(rules.freeSplit ? c.my.circle : pileBases(c, true)[h ? 1 : 0]), PILE_RING]
}
const PILE_RING = 0.3

/** My circle's print: its two gold rings, then what an event prints on it in mint (the mockup's): the
 * gala's second ring, the free split's cut line and the small circles of my extra hands, the five-card
 * rule's five dots inside its top, lit one per card of my hand in play. */
export function circleMarks(c: Layout, rules: PrintRules, marks: PrintMarks): Mark[] {
  const [x, z] = c.my.circle, r = c.ring
  const out: Mark[] = [{ kind: 'ring', x, z, r, w: 0.04, ink: 'gold' }, { kind: 'ring', x, z, r: r - 0.07, w: 0.014, ink: 'gold' }]
  if (rules.gala) {
    const [gx, gz, gr] = galaSpot(c, rules, marks)
    out.push({ kind: 'ring', x: gx, z: gz, r: gr, w: 0.03, ink: 'mint' })
  }
  if (rules.freeSplit) {
    out.push({ kind: 'dash', x0: x, z0: z - r + 0.04, x1: x, z1: z + r - 0.04, w: 0.025, on: 0.07, off: 0.06, ink: 'mint' })
    for (const [mx, mz] of c.mini.slice(0, Math.max(0, marks.extraHands))) {
      out.push({ kind: 'ring', x: mx, z: mz, r: c.miniR, w: 0.028, ink: 'mint' }, { kind: 'ring', x: mx, z: mz, r: c.miniR - 0.05, w: 0.01, ink: 'mint' })
    }
  }
  if (rules.five) {
    for (let k = 0; k < 5; k++) {
      const a = Math.PI / 2 + (k - 2) * 0.34, dx = x + Math.cos(a) * (r - 0.17), dz = z + Math.sin(a) * (r - 0.17)
      out.push(k < marks.fiveLit ? { kind: 'dot', x: dx, z: dz, r: 0.04, ink: 'mint' } : { kind: 'ring', x: dx, z: dz, r: 0.034, w: 0.012, ink: 'mint' })
    }
  }
  return out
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
  /** The angle each of the three lines spans (0 for an empty one). */
  spans: [number, number, number]
}

const FONT = "'Limelight', 'Josefin Sans', Georgia, serif"
/** Canvas px per world unit. */
const K = 260

/** Paints the sheet for a layout: the three lines along their arcs (an empty one draws nothing), my
 * circle and its marks, the crupiê's box and its word. Without a 2D canvas (tests) the sheet is blank
 * and the spans are estimated. */
export function paintPrint(lines: PrintLines, c: Layout, words: PrintWords, rules: PrintRules, marks: PrintMarks): PrintSheet {
  const a = TABLE_A + 0.1, b = c.B + 0.1
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(2 * a * K)
  canvas.height = Math.round(2 * b * K)
  const rect: PrintRect = [-a, -b, 2 * a, 2 * b]
  let g: CanvasRenderingContext2D | null = null
  try { g = canvas.getContext('2d') } catch { /* no 2D canvas */ }
  if (!g) {
    const est = (ch: string, size: number) => (ch === ' ' ? 0.3 : 0.62) * size
    return { canvas, rect, spans: lines.map((l, i) => (l.text ? arcFit(l.text, c.arcs[i]!, est).span : 0)) as PrintSheet['spans'] }
  }
  const ctx = g
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(K, 0, 0, -K, a * K, b * K) // world x to the right, z up
  const ink = (kind: PrintLine['ink']) => (kind === 'mint' ? 'rgb(0,255,0)' : 'rgb(255,0,0)')
  ctx.lineCap = 'round'
  const text = (str: string, x: number, z: number, size: number, kind: PrintLine['ink'], rot = 0) => {
    ctx.save(); ctx.translate(x, z); ctx.scale(1, -1); ctx.rotate(-rot)
    ctx.fillStyle = ink(kind); ctx.font = `${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(str, 0, 0)
    ctx.restore()
  }
  const measure = (ch: string, size: number) => { ctx.font = `${size}px ${FONT}`; return ctx.measureText(ch).width }
  const spans = lines.map((line, i) => {
    if (!line.text) return 0
    const fit = arcFit(line.text, c.arcs[i]!, measure)
    for (const lt of fit.letters) text(lt.ch, lt.x, lt.z, fit.size, line.ink, lt.rot)
    return fit.span
  }) as PrintSheet['spans']
  for (const mk of circleMarks(c, rules, marks)) {
    ctx.strokeStyle = ctx.fillStyle = ink(mk.ink)
    ctx.beginPath()
    if (mk.kind === 'dash') {
      ctx.save(); ctx.setLineDash([mk.on, mk.off]); ctx.lineWidth = mk.w; ctx.moveTo(mk.x0, mk.z0); ctx.lineTo(mk.x1, mk.z1); ctx.stroke(); ctx.restore()
    } else {
      ctx.arc(mk.x, mk.z, mk.r, 0, 2 * Math.PI)
      if (mk.kind === 'dot') ctx.fill()
      else { ctx.lineWidth = mk.w; ctx.stroke() }
    }
  }
  const [x0, z0, x1, z1] = c.box
  ctx.strokeStyle = ink('gold'); ctx.lineWidth = 0.03; ctx.beginPath(); ctx.roundRect(x0, z0, x1 - x0, z1 - z0, 0.18); ctx.stroke()
  // the box's word breaks its top line
  ctx.fillStyle = '#000'; ctx.fillRect((x0 + x1) / 2 - 0.72, z1 - 0.2, 1.44, 0.4)
  text(words.box, (x0 + x1) / 2, z1, 0.25, 'gold')
  return { canvas, rect, spans }
}
