/** A chaos card painted once on a canvas: chaos ink, a double rule, its figure, its name and its line.
 * The rule panel shows it, and so does the table when the other side plays one. */

import { isUpgraded } from '../../kit/cardId'
import { figureOf, isLegendary } from './deck'

export const FACE = { w: 330, h: 480 }
const SCALE = 2
const DISPLAY = 'Limelight, serif', BODY = '"Josefin Sans", sans-serif'
const CHAOS = { from: '#1c0b52', mid: '#12063a', to: '#0c0429', ink: '#3cffd0', pool: 'rgba(128,92,255,.42)' }
const LEGEND = { from: '#3a0714', mid: '#24040c', to: '#1b0309', ink: '#f3dd92', pool: 'rgba(255,120,90,.34)' }
const TEXT = '#eafff7', GOLD = '#e7c96a'

/** The text in lines no wider than `width`, broken between words. */
export function wrapLines(text: string, width: number, measure: (text: string) => number): string[] {
  const lines: string[] = []
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1]
    if (last !== undefined && measure(`${last} ${word}`) <= width) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines
}

/** A long name of several words takes two lines. */
export function nameLines(name: string): string[] {
  const at = name.indexOf(' ')
  return name.length > 12 && at > 0 ? [name.slice(0, at), name.slice(at + 1)] : [name]
}

/** The largest size, from `size` down, at which every line fits `width`. */
export function fitSize(lines: string[], size: number, width: number, measure: (text: string, size: number) => number): number {
  while (size > 12 && lines.some((line) => measure(line, size) > width)) size--
  return size
}

function box(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r)
  g.closePath()
}

function sheet(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = FACE.w * SCALE; canvas.height = FACE.h * SCALE
  return canvas
}

function paint(canvas: HTMLCanvasElement, legendary: boolean, plus: boolean, words: { name: string; line: string }, figure: HTMLImageElement): void {
  const g = canvas.getContext('2d')
  if (!g) return
  const { w, h } = FACE, tone = legendary ? LEGEND : CHAOS
  g.setTransform(SCALE, 0, 0, SCALE, 0, 0)
  g.clearRect(0, 0, w, h)
  g.save()
  box(g, 0, 0, w, h, 20); g.clip()
  const ground = g.createLinearGradient(0, 0, w, h)
  ground.addColorStop(0, tone.from); ground.addColorStop(0.5, tone.mid); ground.addColorStop(1, tone.to)
  g.fillStyle = ground; g.fillRect(0, 0, w, h)
  g.strokeStyle = tone.ink
  g.lineWidth = 3; box(g, 11, 11, w - 22, h - 22, 13); g.stroke()
  g.lineWidth = 1; box(g, 19, 19, w - 38, h - 38, 9); g.stroke()
  const pool = g.createRadialGradient(w / 2, 132, 10, w / 2, 132, 150)
  pool.addColorStop(0, tone.pool); pool.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = pool; g.fillRect(22, 22, w - 44, 236)
  if (figure.naturalWidth) { g.imageSmoothingQuality = 'high'; g.drawImage(figure, w / 2 - 112, 24, 224, 224) }
  g.textAlign = 'center'; g.fillStyle = tone.ink
  const measure = (text: string, size: number) => { g.font = `400 ${size}px ${DISPLAY}`; return g.measureText(text).width }
  const name = nameLines(words.name), size = fitSize(name, name.length > 1 ? 42 : 50, w - 52, measure)
  g.font = `400 ${size}px ${DISPLAY}`
  name.forEach((line, i) => g.fillText(line, w / 2, (name.length > 1 ? 280 : 298) + i * 42))
  if (plus) { g.strokeStyle = GOLD; g.lineWidth = 5; box(g, 5, 5, w - 10, h - 10, 17); g.stroke() }
  g.fillStyle = plus ? tone.ink : TEXT; g.font = `700 24px ${BODY}`
  wrapLines(words.line, w - 62, (text) => g.measureText(text).width).forEach((line, i) => g.fillText(line, w / 2, 364 + i * 29))
  g.restore()
}

/** The painted card; an improved one ("chess.lava+") has a gold rim, and its line, what it gained, in the
 * ink of its name. It is painted at once, and again when its figure and the fonts have arrived. */
export function cardFace(id: string, words: { name: string; line: string }): HTMLCanvasElement {
  const canvas = sheet()
  const figure = new Image()
  const draw = () => paint(canvas, isLegendary(id), isUpgraded(id), words, figure)
  figure.onload = draw
  figure.src = figureOf(id)
  draw()
  if (document.fonts) void Promise.all([document.fonts.load(`400 50px ${DISPLAY}`), document.fonts.load(`700 24px ${BODY}`)]).then(draw, () => undefined)
  return canvas
}

/** The back every chaos card has. */
export function cardBack(): HTMLCanvasElement {
  const canvas = sheet(), g = canvas.getContext('2d'), { w, h } = FACE
  if (!g) return canvas
  g.setTransform(SCALE, 0, 0, SCALE, 0, 0)
  box(g, 0, 0, w, h, 20); g.clip()
  g.fillStyle = CHAOS.to; g.fillRect(0, 0, w, h)
  g.strokeStyle = 'rgba(82,0,255,.85)'; g.lineWidth = 2
  for (let x = -h; x < w + h; x += 22) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + h, h); g.moveTo(x, h); g.lineTo(x + h, 0); g.stroke() }
  g.strokeStyle = CHAOS.ink; g.lineWidth = 3; box(g, 13, 13, w - 26, h - 26, 12); g.stroke()
  g.beginPath()
  for (let i = 0; i < 6; i++) g.lineTo(w / 2 + Math.cos((i * Math.PI) / 3) * 70, h / 2 + Math.sin((i * Math.PI) / 3) * 70)
  g.closePath(); g.fillStyle = CHAOS.to; g.fill(); g.stroke()
  g.fillStyle = CHAOS.ink; g.font = `400 84px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText('C', w / 2 + 2, h / 2 + 6)
  return canvas
}
