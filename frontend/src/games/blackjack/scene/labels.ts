/** The words on the 21's brass: each seat's name tag with its status line and its chaos backs, the
 * crupiê's plate, the dial of the Limite móvel, a plate per hand of my split, and my own lines beside
 * the balance. Totals are the view's (`total`, `soft`); nothing here adds a card. */

import { TAU } from '../../kit/render/math'
import { EVENT, type HandModel, myHandInPlay, type SeatModel, type TableModel } from './model'
import type { PrintWords } from './print'

/** The words the scene draws, from i18n (`blackjack.table.*`): the scene has no word of its own. */
export interface Words {
  print: PrintWords
  /** The crupiê's plate: "Crupiê". */
  house: string
  /** A seat's bet while bets are open: "Aposta 25". */
  bet(amount: string): string
  /** "Estourou · 24" */
  bust(total: number): string
  /** A split seat's totals: "Mãos 20 e 18", "Mãos 20, 18 e 17". */
  hands(totals: string[]): string
  /** A hand that stood on its fifth card under the Regra dos cinco: "5 cartas · 19". */
  five(total: number): string
  /** A plate of my split: "Mão 1". */
  hand(n: number): string
  /** My line with three or four hands: the one in play and its total, "Mão 2 de 4 · 15". */
  handOf(n: number, of: number, total: string): string
  /** A seat out of the match: "Fora". */
  out: string
  /** My lines beside the balance. */
  myBet(amount: string, min: string | null): string
  myTotal(total: string): string
  myOut: string
  format(n: number): string
  /** A seat's action on its plate: "Pede · 21", "Dobra · 19", "Parou · 18", "Estourou · 24", "Divide",
   * "Seguro · 15". `total` is the hand's label (a soft hand reads "18/8"). */
  act(kind: ActKind, total: string): string
  /** A natural, on a plate: "Blackjack". */
  natural: string
  /** The crupiê stands: "Para · 17". */
  dealerStands(total: number): string
  /** Another seat's result on its plate: "+50 · 1.050", "Blackjack +75", "−50 · 950", "Empate · 1.000". */
  result(delta: number, chips: number, blackjack: boolean): string
  /** A card a seat plays, on its plate: "Joga Limite móvel". */
  plays(id: string): string
  /** A chaos event's name with its variant: "Limite móvel 19", "Dealer bêbado 18". */
  card(id: string, params: Record<string, unknown>): string
  /** One line of what it changes, when it is the only one active; `by` says whom a card played from
   * a hand serves (me, another seat; null: the table drew it, so everyone). */
  short(id: string, params: Record<string, unknown>, by?: 'me' | 'other' | null): string
  /** Its short name and its line, for two active at once ("Bêbado 18", "o dealer pede até 18"). */
  tiny(id: string, params: Record<string, unknown>): [string, string]
  /** The "Na próxima" pill: the event, who played it (null: drawn) and how many more wait. */
  next(id: string, params: Record<string, unknown>, by: string | null, queued: number): string
  /** Who played it, when it was me: "sua". */
  you: string
  /** The cartouche with nothing active: "Sem evento", "A mesa joga as regras da casa". */
  calm: [string, string]
  /** Own-turn rules. Who played a rule of the table's, when it was me: "você". */
  me: string
  /** The cartouche with no rule of the table on: "Rodada 7 de 10". */
  round(n: number, total: number): string
  /** A collective card in play, its name and what it does with who played it: "Limite 19" over "Para a
   * mesa toda · Bia"; `left` counts the rounds a curse still has. */
  ruling(id: string, params: Record<string, unknown>, left: number, by: string): [string, string]
  /** The same in a word or two, to join with another: "Bêbado 18", "Limite 25". */
  rulingShort(id: string, params: Record<string, unknown>): string
  /** Who played the two or three in play. */
  rulings(by: string[]): string
  /** A card another player plays: "Bia joga Rodada de gala"; then what the one played does. */
  playedBy(name: string, id: string): string
  does(id: string, params: Record<string, unknown>): string
  /** A blackjack a new limit takes: on a plate, and mine in the cartouche. */
  falls(total: string): string
  myFalls(total: string): string
  /** A chaos card just dealt to me. */
  newCard(id: string): string
  /** The cartouche's short messages: the cursed card dealt (null: to me), my insurance used, the Draft. */
  marked(who: string | null): string
  insured: string
  /** One of my chaos cards, discarded. */
  discarded(id: string): string
  /** What my pile dragged off the circle on my turn will do: "Dobrar", "Dividir", "Dividir ou dobrar". */
  drag: { double: string; split: string; either: string; surrender: string }
  draft(id: string): string
  /** The cursed card's toll on my round: "Carta marcada: −50 para a casa". */
  toll(n: number): string
  /** The turn pill's words for the moments the table stages. */
  peek: string
  dealerTurn: string
  turnOf(name: string): string
  /** The brass word of a bust. */
  busted: string
  /** The ladder's brass: "Empate", "Dobrou!", "+50", "As duas!", "3 seguidas". */
  push: string
  doubled: string
  plus(amount: string): string
  both: string
  streak(n: number): string
  /** The brass of a five-card hand: "5 cartas". */
  fiveStamp: string
  /** Bandeira branca: a bot's tag as it gives up ("Rende"), what came back ("Rendeu · 25 de volta"),
   * my line and brass ("Rendeu"), and the cartouche's line ("Rendeu: 25 de volta"). */
  surrender: { act: string; done(refund: string): string; mine: string; message(refund: string): string }
  /** What the live region says of a moment. */
  live(e: LiveEvent): string
}

export type ActKind = 'hit' | 'stand' | 'double' | 'split' | 'freeSplit' | 'bust' | 'insurance'

/** A moment for screen readers (the words are i18n'd by the table). */
export type LiveEvent =
  | { kind: 'deal'; round: number }
  | { kind: 'act'; seat: number; act: ActKind; total: string }
  | { kind: 'surrender'; seat: number; refund: number }
  | { kind: 'dealer'; total: number; busted: boolean; natural: boolean }
  | { kind: 'result'; seat: number; delta: number; blackjack: boolean }
  | { kind: 'event'; id: string; params: Record<string, unknown>; on: boolean }
  | { kind: 'played'; id: string; seat: number }
  | { kind: 'stake'; id: string }

/** A hand's total as it reads: "18/8" for a soft hand (the low total after the slash), a single
 * number when the hand is on the target or hard. */
export function handLabel(h: Pick<HandModel, 'total' | 'soft'>, target: number): string {
  return h.soft && h.total !== target ? `${h.total}/${h.total - 10}` : String(h.total)
}

/** The line under a seat's name, at rest. */
export function seatLine(s: SeatModel, target: number, w: Words): string {
  if (s.eliminated) return w.out
  const [a, b] = s.hands
  if (!a) return s.bet !== null ? w.bet(w.format(s.bet)) : w.format(s.chips)
  if (b) return w.hands(s.hands.map((h) => String(h.total)))
  if (a.busted) return w.bust(a.total)
  if (a.surrendered) return w.surrender.done(w.format(a.refund))
  if (a.five) return w.five(a.total)
  return `${handLabel(a, target)} · ${w.format(s.chips)}`
}

/** The crupiê's line: the total of the cards I see, or its bust. */
export function houseLine(m: TableModel, w: Words): string {
  const d = m.dealer
  if (!d.cards.length || d.total === null) return ''
  return d.total > m.target && d.cards.every((c) => c !== null) ? w.bust(d.total) : String(d.total)
}

/** My lines beside the balance (the HUD's): the bet while bets are open, then the bet and my total,
 * or a line per hand of a split; none once the match is over. */
export function myLines(m: TableModel, minBet: number, w: Words): string[] {
  const me = m.seats[0]!
  if (me.eliminated) return [w.myOut]
  // the match is over: no bet any more
  if (m.phase === 'over' || m.phase === 'discarding') return []
  const [a, b] = me.hands
  if (!a) return [w.myBet(w.format(me.bet ?? 0), w.format(minBet))]
  const total = (h: HandModel) => (h.busted ? String(h.total) : handLabel(h, m.target))
  // three or four hands (the Divisão livre): one line, the hand in play
  if (me.hands.length > 2) { const h = myHandInPlay(m); return [w.handOf(h + 1, me.hands.length, total(me.hands[h]!))] }
  if (b) return [`${w.hand(1)} ${total(a)}`, `${w.hand(2)} ${total(b)}`]
  return [w.myBet(w.format(a.bet), null), a.surrendered ? w.surrender.mine : w.myTotal(total(a))]
}

/** A medallion's two tones, by a bot's personality; the house's own. */
export const TONES: Record<string, [string, string]> = {
  rock: ['#2a3138', '#0c1014'], maniac: ['#3a1520', '#120609'], fisher: ['#1d3328', '#0a1410'], house: ['#1b1408', '#0a0703'],
}
export const toneOf = (style: string | null): [string, string] => TONES[style ?? ''] ?? TONES.fisher!
/** A name's monogram: its first letter after an article ("A Rocha" -> "R"). */
export const monogram = (name: string): string => (name.replace(/^(A|O|As|Os)\s+/u, '').trim()[0] ?? '?').toUpperCase()

const DISP = "'Limelight', 'Josefin Sans', Georgia, serif"
const LW = 512, LH = 128, MS = 256
/** Label atlas cells: the others' places are 1 to 5; the crupiê's plate and medallion; my split's two plates. */
export const LABEL = { house: 7, myHand: 8 } as const

/** Engraves plate `i` (the mockup's `plate`): the name, a line under it, and the backs of the chaos
 * cards the seat holds beside the name. Alpha is the engraving. */
export function paintPlate(ctx: CanvasRenderingContext2D, i: number, name: string, sub: string, nChaos = 0): void {
  const x = (i % 2) * LW, y = Math.floor(i / 2) * LH
  ctx.clearRect(x, y, LW, LH)
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round'
  const free = LW - 50 - nChaos * 64
  let fs = 66; ctx.font = `400 ${fs}px ${DISP}`
  while (ctx.measureText(name).width > free && fs > 30) { fs -= 2; ctx.font = `400 ${fs}px ${DISP}` }
  ctx.fillText(name, x + LW / 2, y + 56); ctx.lineWidth = 3.2; ctx.strokeText(name, x + LW / 2, y + 56)
  let fz = 52; ctx.font = `400 ${fz}px ${DISP}`
  while (ctx.measureText(sub).width > LW - 40 && fz > 30) { fz -= 2; ctx.font = `400 ${fz}px ${DISP}` }
  ctx.fillText(sub, x + LW / 2, y + 112); ctx.lineWidth = 2.6; ctx.strokeText(sub, x + LW / 2, y + 112)
  for (let k = 0; k < nChaos; k++) {
    ctx.save(); ctx.translate(x + LW - 40 - k * 30, y + 48); ctx.rotate(-0.12 + k * 0.12)
    ctx.lineWidth = 4; ctx.strokeRect(-13, -19, 26, 38); ctx.lineWidth = 2; ctx.strokeRect(-7, -12, 14, 24)
    ctx.restore()
  }
}

/** While a card another player played lasts, their medallion shows its figure in mint in place of the
 * letter (the mockup's `markMedal`), and how many more last with it. */
export function paintMark(ctx: CanvasRenderingContext2D, i: number, id: string, more: number): void {
  const x = (i % 4) * MS, y = LH * 6 + Math.floor(i / 4) * MS
  ctx.clearRect(x, y, MS, MS)
  ctx.save(); ctx.translate(x + MS / 2, y + MS / 2)
  const g = ctx.createRadialGradient(-30, -40, 10, 0, 0, MS / 2); g.addColorStop(0, '#123a31'); g.addColorStop(1, '#04100c')
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, MS / 2, 0, TAU); ctx.fill()
  ctx.strokeStyle = ctx.fillStyle = '#7dffe0'
  ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, 0, 108, 0, TAU); ctx.stroke()
  ctx.lineWidth = 13; ctx.lineCap = 'round'; ctx.lineJoin = 'round'
  const line = (...p: [number, number][]) => { ctx.beginPath(); p.forEach(([a, b], k) => (k ? ctx.lineTo(a, b) : ctx.moveTo(a, b))); ctx.stroke() }
  const dot = (a: number, b: number, r: number) => { ctx.beginPath(); ctx.arc(a, b, r, 0, TAU); ctx.fill() }
  if (id === EVENT.gala) {
    ctx.beginPath(); ctx.arc(0, -46, 58, 0, Math.PI); ctx.closePath(); ctx.stroke()
    line([0, 14], [0, 62]); line([-36, 66], [36, 66])
  } else if (id === EVENT.five) {
    for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + (k * TAU) / 5; dot(Math.cos(a) * 56, Math.sin(a) * 56, 18) }
  } else if (id === EVENT.faceUp) {
    ctx.beginPath(); ctx.arc(-10, -18, 48, 0, TAU); ctx.stroke(); line([24, 18], [62, 60])
  } else if (id === EVENT.free) {
    ctx.strokeRect(-62, -48, 46, 92); ctx.strokeRect(16, -48, 46, 92); line([0, -74], [0, 74])
  } else if (id === EVENT.joker) line([-62, 44], [-74, -34], [-30, 4], [0, -64], [30, 4], [74, -34], [62, 44], [-62, 44])
  if (more > 0) { ctx.font = `400 60px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(`+${more}`, 62, 78) }
  ctx.restore()
}

/** The Limite móvel's dial: the crupiê's medallion with the target engraved in mint. */
export function paintDial(ctx: CanvasRenderingContext2D, i: number, text: string): void {
  const x = (i % 4) * MS, y = LH * 6 + Math.floor(i / 4) * MS
  ctx.clearRect(x, y, MS, MS)
  ctx.save(); ctx.translate(x + MS / 2, y + MS / 2)
  const g = ctx.createRadialGradient(-30, -40, 10, 0, 0, MS / 2); g.addColorStop(0, '#123a31'); g.addColorStop(1, '#04100c')
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, MS / 2, 0, TAU); ctx.fill()
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * TAU, L = k % 2 ? 100 : 86
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * L, Math.sin(a) * L); ctx.lineTo(Math.cos(a) * 118, Math.sin(a) * 118)
    ctx.strokeStyle = k % 6 === 0 ? 'rgba(60,255,208,.9)' : 'rgba(212,175,55,.45)'; ctx.lineWidth = k % 6 === 0 ? 5 : 3; ctx.stroke()
  }
  ctx.beginPath(); ctx.arc(0, 0, 76, 0, TAU); ctx.strokeStyle = 'rgba(60,255,208,.8)'; ctx.lineWidth = 3; ctx.stroke()
  ctx.fillStyle = '#9fffe6'; ctx.font = `400 ${text.length > 2 ? 80 : 104}px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 0, 8)
  ctx.restore()
}
