/** The 21's phone table, seen straight from above ("Os círculos impressos"): where everything lies.
 * The mockup's `compose`: a vertical flow measured in the px of a 390-wide phone, made first for
 * about 390 x 633 (a browser inside an app); a taller screen only gains room, between 633 and 844.
 * Points are world [x, z]: x to the right, z up the screen, 55.71 px of the 390 design per unit. */

import { clamp, lerp, type Vec2 } from '../../kit/render/math'
import { PLATE_D, PLATE_W } from '../../kit/render/mesh'

/** Px of a 390-wide phone per world unit. */
export const PX = 55.71
/** The felt's half width; the leather takes the screen's edges. */
export const TABLE_A = 3.0
export const TABLE_EXP = 5
/** The sizes the table is made and checked for (spec §5.2); the first is the owner's own browser. */
export const REFERENCE_SIZES: readonly (readonly [number, number])[] = [[390, 633], [390, 844], [412, 915]]
/** A card's width and length at size 1. */
export const CARD_W = 0.62
export const CARD_L = 0.87
/** The HUD's balance, anchored at the screen's left over the bar: where it starts and how wide a
 * character of it is (Limelight, 2.1rem), in CSS px. The felt keeps clear of it. */
export const BALANCE = { left: 14, char: 13.4 } as const
/** A free split's small circle's radius. */
const MINI_R = 0.2
/** My bust insurance token's radius on the felt (the token mesh at 1.5). */
const TOKEN_R = 0.17 * 1.5
export const TRAY_DENS = [5, 25, 100, 500] as const
export type TrayDen = (typeof TRAY_DENS)[number]

export interface Size { w: number; h: number }

/** The plates' size on the felt: never smaller than a name can be read at. */
export const plateK = (scale: number): number => Math.max(1.0, 92 / (PLATE_W * scale))

/** How many of the others sit on each side (decision 4). */
export function seatSlots(others: number): { left: number; right: number } {
  const left = Math.min(3, Math.ceil(others / 2))
  return { left, right: Math.max(0, others - left) }
}

/** A seat's side and its row from the top. After me the play order goes up the left side, then down
 * the right side. */
export function slotOf(seat: number, me: number, seats: number): { side: -1 | 1; k: number } {
  const d = (seat - me + seats) % seats
  const { left } = seatSlots(seats - 1)
  return d <= left ? { side: -1, k: left - d } : { side: 1, k: d - left - 1 }
}

/** Another seat's place at a side, facing the middle: a straight row (medallion at the edge, then the
 * name tag) over a column of cards turned toward it, about half of each under the leather. */
export interface Place {
  side: -1 | 1
  /** Its row from the top of its side. */
  k: number
  /** It sits beside the crupiê's box (the top left seat of a full table on a short screen). */
  beside: boolean
  /** Its band on the screen, in design px. */
  top: number
  bottom: number
  /** Its cards' size, width, length and the step from one to the next. */
  sc: number
  Wc: number
  Lc: number
  step: number
  /** Its tag's size. */
  pk: number
  cardX: number
  /** z of the first card's top edge. */
  firstTop: number
  /** The room its column of cards may take, along z. */
  handRoom: number
  medal: Vec2
  tag: Vec2
  token: Vec2
}

export interface Arc { c: Vec2; r: number; size: number }

export interface Layout {
  size: Size
  seats: number
  me: number
  /** CSS px per design px, and the screen's height in design px. */
  s: number
  H: number
  /** CSS px per world unit. */
  scale: number
  /** The felt's half length. */
  B: number
  /** 0 at 633 design px tall, 1 from 844. */
  t: number
  X(px: number): number
  Z(py: number): number
  P(px: number, py: number): Vec2
  /** Card sizes: the crupiê's, a card on the stage, mine. */
  S: { dealer: number; out: number; me: number }
  /** The flow's lines, in design px. */
  px: { boxLeft: number; boxRight: number; boxTop: number; boxBot: number; plateY: number; goldY: number; mintY: number; extraY: number; zoneTop: number; meY: number; meTop: number; meH: number; barTop: number }
  dealer: { cards: Vec2; plate: Vec2; medal: Vec2 }
  /** The printed box: x0, z0 (its bottom), x1, z1 (its top). */
  box: [number, number, number, number]
  shoe: Vec2
  glass: Vec2
  /** Where chips leave from and go to. */
  bank: Vec2
  my: { cards: Vec2; circle: Vec2 }
  /** My circle's radius. */
  ring: number
  /** By drawn place: 0 is me (no place), then the others in play order. */
  places: (Place | null)[]
  placeOf(seat: number): number
  besideBox: boolean
  /** The natural's line, the dealer's, and a third that stays empty until an event adds a rule. */
  arcs: [Arc, Arc, Arc]
  /** The top of the free stage in the middle, under the arcs. */
  stageTop: number
  myStamp: Vec2
  /** The turn pill's distance from the screen's bottom, in CSS px: over my cards, and a little higher
   * over the plates of my split's hands (still under the right side's last seat). */
  turnBottom: number
  turnBottomSplit: number
  toastTop: number
  tray: { den: TrayDen; p: Vec2 }[]
  balance: Vec2
  /** My bust insurance token: left of my cards' top corner; under my first hand when I split (its
   * plates take the room above). */
  seguro: Vec2
  seguroSplit: Vec2
  /** My chaos cards: the fan while bets are open, the small stack during a round; the Draft's card in the box. */
  fan: Vec2
  /** The stack lies beside my balance, however many characters the balance has. */
  stackAt(balanceChars: number): Vec2
  stake: Vec2
  /** Own-turn rules: my chaos cards lie face up beside my hand (`stack`), or in the middle of my band
   * while no cards of mine are down (`stackBet`): their size, and how far each lies under the last. */
  stack: Vec2
  stackBet: Vec2
  stackS: number
  stackStep: number
  /** Where a chaos card is read, in design px: from under the crupiê's plate to over my hand. */
  read: { top: number; bot: number }
  /** The Draft's card under the own-turn rules, larger: where it lies and its size. */
  stakeBig: { at: Vec2; s: number }
  /** The wave's chaos objects: the champagne bucket under the shoe, the peek mirror at the crupiê's
   * medallion, the bell at the shoe's foot, the white flag and the brass blade by my circle; under the
   * own-turn rules my gala's coupe and my own mirror below it. */
  objects: { bucket: Vec2; mirror: Vec2; bell: Vec2; flag: Vec2; blade: Vec2; coupe: Vec2; myMirror: Vec2 }
  /** A free split's extra hands: their small circles in a row over mine, and their radius. */
  mini: [Vec2, Vec2, Vec2]
  miniR: number
  /** Three or four hands of mine: the ones waiting lie small on a row above my band (its middle, its
   * cards' z and their size), between the left column's cards (a split's second hand stepped in, a
   * double's card askew) and the first small circle (`l`, `r`). */
  row: { x: number; z: number; sc: number; l: number; r: number }
  /** The turn's pill over the small circles (two hands), and over the plates of the row (three or
   * four), in CSS px from the screen's bottom. */
  turnMini: number
  turnRow: number
}

export function compose(size: Size, seats: number, me: number): Layout {
  const s = size.w / 390, H = size.h / s
  const scale = size.w / (2 * (TABLE_A + 0.5))
  const B = Math.max(5.6, size.h / scale / 2 - 0.5)
  const X = (px: number) => (px - 195) / PX, Z = (py: number) => (H / 2 - py) / PX
  const P = (px: number, py: number): Vec2 => [X(px), Z(py)]
  const t = clamp((H - 633) / (844 - 633), 0, 1), l = (a: number, b: number) => lerp(a, b, t)
  const S = { dealer: l(1.25, 1.45), out: l(0.95, 1.02), me: l(1.45, 1.6) }
  // the crupiê: the printed box with its cards, the shoe beside it, its plate under it, then the two arcs
  const boxTop = l(70, 92), boxH = l(86, 144), boxBot = boxTop + boxH
  const plateY = boxBot + l(14, 18), goldY = plateY + l(34, 52), mintY = goldY + l(20, 30)
  // the third arc: empty with the house's rules, an event's rule burns into it in mint (its room is always kept)
  const extraY = mintY + l(20, 27)
  const y0 = extraY + l(8, 28)
  const barTop = H - 66, meY = barTop - l(46, 70), meH = CARD_L * S.me * PX, meTop = meY - meH / 2 - 8
  // the others
  const sc = l(1.3, 1.5), Lc = CARD_L * sc, Wc = CARD_W * sc, step = Wc * 0.5, pk = l(0.8, 0.9)
  const plateLen = PLATE_W * pk * 1.03, plateH = PLATE_D * pk * 1.03, medR = 0.42 * 0.56 * 1.03
  const rowH = plateH * PX + 6, tall = (n: number) => rowH + (Wc + (n - 1) * step) * PX
  const zoneTop = y0 - 4, room = meTop - zoneTop
  const seatAt = (side: -1 | 1, k: number, top: number, bottom: number, beside = false): Place => {
    const tagZ = Z(top + rowH / 2 - 3)
    return {
      side, k, beside, top, bottom, sc, Wc, Lc, step, pk,
      cardX: side * (TABLE_A - 0.05 * Lc), firstTop: Z(top + rowH), handRoom: Math.max(Wc, (bottom - top - rowH) / PX),
      medal: [side * (TABLE_A - medR - 0.03), tagZ], tag: [side * (TABLE_A - 2 * medR - 0.08 - plateLen / 2), tagZ],
      token: [side * (TABLE_A - 2 * medR - 0.16 - plateLen - 0.2), tagZ],
    }
  }
  const col = (side: -1 | 1, n: number, top: number, bottom: number, k0 = 0, gap = 8): Place[] => {
    const each = (bottom - top - gap * (n - 1)) / n
    return Array.from({ length: n }, (_, k) => seatAt(side, k0 + k, top + k * (each + gap), top + k * (each + gap) + each))
  }
  const { left: nl, right: nr } = seatSlots(seats - 1)
  // three on the left fit under the arcs on a taller screen; on a short one the first sits beside the crupiê's box.
  // Two or fewer always sit under the arcs, in the rows a full table gives them.
  const fits = tall(2) + tall(2) + tall(3) + 12 <= room
  const besideBox = nl === 3 && !fits
  const left = nl === 3
    ? (fits ? col(-1, 3, zoneTop, meTop) : [seatAt(-1, 0, l(66, 88), zoneTop - 8, true), ...col(-1, 2, zoneTop, meTop, 1)])
    : col(-1, 2, zoneTop, meTop).slice(0, nl)
  // the right side ends above the turn's pill, which sits right, over my cards
  const right = col(1, 2, zoneTop, meTop - 44).slice(0, nr)
  const placeOf = (seat: number) => (seat - me + seats) % seats
  const places: (Place | null)[] = [null]
  for (let d = 1; d < seats; d++) places.push(d <= nl ? left[nl - d]! : right[d - nl - 1]!)
  const boxLeft = besideBox ? 146 : 56, boxRight = 296, bcx = (boxLeft + boxRight) / 2
  const circle = P(326, meY + l(8, 22))
  // my token stands clear of my first card's left edge, and of the fan's first card (three open, each a little turned)
  const myLeft = X(225) - (CARD_W * S.me + 0.06), fs = S.me * 0.85
  const fanLeft = X(225) - 0.62 - ((CARD_W * fs) / 2) * Math.cos(0.12) - ((CARD_L * fs) / 2) * Math.sin(0.12)
  return {
    size, seats, me, s, H, scale, B, t, X, Z, P, S,
    px: { boxLeft, boxRight, boxTop, boxBot, plateY, goldY, mintY, extraY, zoneTop, meY, meTop, meH, barTop },
    dealer: { cards: P(bcx, boxTop + boxH / 2), plate: P(bcx + 36, plateY), medal: P(bcx - 31, plateY) },
    box: [X(boxLeft), Z(boxBot), X(boxRight), Z(boxTop)],
    shoe: P(330, boxTop + 40), glass: P(315, boxBot + 15), bank: P(bcx, boxTop + 22),
    my: { cards: P(225, meY), circle },
    ring: l(0.5, 0.6),
    places, placeOf, besideBox,
    arcs: [{ c: [0, Z(goldY) + 5.6], r: 5.6, size: l(0.22, 0.27) }, { c: [0, Z(mintY) + 6.4], r: 6.4, size: l(0.18, 0.22) }, { c: [0, Z(extraY) + 7.2], r: 7.2, size: l(0.16, 0.2) }],
    stageTop: Z(y0 + 10),
    myStamp: P(225, meY - meH / 2 - 26),
    turnBottom: (H - (meY - meH / 2) + 6) * s,
    turnBottomSplit: (H - (meY - meH / 2) + 6 + 12) * s,
    toastTop: (y0 + 30) * s,
    tray: TRAY_DENS.map((den, k) => ({ den, p: P(27 + k * 43, H - 31) })),
    balance: P(40, barTop - 30),
    seguro: [Math.min(myLeft, fanLeft) - TOKEN_R - 2 / PX, Z(meY - meH / 2 + 8)],
    seguroSplit: P(186, meY + 0.4 * meH + 15),
    fan: P(225, meY),
    stackAt: (chars) => P(Math.max(132, (BALANCE.left + chars * BALANCE.char) / s + 15), meY + 10),
    stake: P(boxLeft + 22, boxTop + 34),
    stack: P(120, meY - 2), stackBet: P(214, meY - 2), stackS: l(1.24, 1.36), stackStep: l(0.5, 0.56),
    read: { top: plateY + 16, bot: meTop - 6 },
    stakeBig: besideBox ? { at: P(boxLeft + 24, boxTop + 40), s: 0.95 } : { at: P(boxLeft + 32, boxTop + 48), s: 1.3 },
    objects: {
      bucket: P(336, boxBot + l(48, 60)), mirror: P(boxLeft + 16, plateY + 2), bell: P(309, boxTop + l(62, 70)),
      flag: P(351, meY - l(18, 24)), blade: P(337, meY + l(22, 36)),
      coupe: P(350, meY + l(38, 58)), myMirror: P(298, meY + l(38, 58)),
    },
    mini: [P(301, meTop - 14), P(327, meTop - 14), P(353, meTop - 14)], miniR: MINI_R,
    row: { x: X(168), z: Z(meTop - 8 - (CARD_L * S.out * PX) / 2), sc: S.out, l: -(TABLE_A - 0.05 * Lc) + 0.24 + (Lc / 2) * Math.cos(0.5) + (Wc / 2) * Math.sin(0.5) + 0.06, r: X(301) - MINI_R - 0.1 },
    turnMini: (H - (meTop - 14 - MINI_R * PX - 4)) * s,
    turnRow: (H - (meTop - 8 - CARD_L * S.out * PX - 0.16 * PX - (PLATE_D * plateK(scale) * 0.6 * PX) / 2 - 4)) * s,
  }
}

/** Where my two stacks stand: one in the middle of my circle, or two side by side. */
export const pileBases = (c: Layout, two: boolean): [Vec2, Vec2] =>
  [two ? [c.my.circle[0] - 0.2, c.my.circle[1]] : [...c.my.circle], [c.my.circle[0] + 0.21, c.my.circle[1]]]
