/** Where everything of a view lies at rest (the mockup's poses, `placeBets`, `syncCards` and
 * `drawLabels`): the kit's world filled the 21's way (my place first, then the others in play order,
 * then my second pile, then a free split's three small circles), plus the 21's own objects: the
 * tokens, the glass, the dial, the tray. */

import { cardCell, jokerCell } from '../../kit/render/art'
import { CHIP_H, PLATE_D, PLATE_W } from '../../kit/render/mesh'
import type { Instance } from '../../kit/render/frame'
import { mulberry32, Q, type Quat, type Vec2, type Vec3 } from '../../kit/render/math'
import { breakdown, type Den } from '../../kit/scene/piles'
import type { CardObj, Mark, SeatGeo, Sign, World } from '../../kit/scene/world'
import { askLook, type HandLook, handOpen, handPoses, PLAYABLE_MINT, readPose } from './hand'
import { handLabel, houseLine, LABEL, seatLine, type Words } from './labels'
import { CARD_L, CARD_W, type Layout, pileBases, plateK, PX, TABLE_A, TABLE_EXP, type TrayDen } from './layout'
import { CHAOS_IDS, type HoleLook, myHandInPlay, type TableModel } from './model'

const PI = Math.PI
export const yawQ = (y: number): Quat => Q.axis(0, 1, 0, y)
/** Face down, turned by y. */
export const downQ = (y: number): Quat => Q.mul(Q.axis(0, 1, 0, y), Q.axis(0, 0, 1, PI))
/** Whether a card lies face down. */
export const faceDown = (q: Quat): boolean => Q.rot(q, [0, 1, 0])[1] < 0

export interface Pose { p: Vec3; q: Quat; s: number; light: number }
/** How far a double's card is turned in another seat's column. */
const ASKEW = 0.5

/** The 21's own objects, beside the kit's world. */
export interface Table21 extends HandLook {
  layout: Layout
  model: TableModel
  /** The crupiê's medallion as the Limite móvel's dial. */
  dial: { on: boolean; text: string; ang: number }
  /** The drunk dealer's whisky: 0 gone, 1 standing by the shoe. */
  glass: number
  /** The shoe smokes while the cursed card lasts. */
  curse: boolean
  /** Bust insurance tokens at rest: by each seat that holds one. */
  tokens: { place: number; p: Vec3; s: number; q: Quat; alpha: number }[]
  /** Tokens in flight: from the shoe to a seat that gained a use, or after a card going back to the shoe. */
  tokenFly: { p: Vec3; s: number; spin: number; flip: number; a: number }[]
  /** The chip tray on my rail while bets are open: how many chips of each value stand there. */
  tray: { den: TrayDen; p: Vec2; n: number; pop: number }[]
  /** My chips in the circle while bets are open, before the view carries my bet (plan decision 8):
   * the chips tossed from the tray, those still in the air among them. */
  circle: number
  /** Chips tossed from the tray, in the air or hopping on the stack (bets.ts). */
  tosses: Toss[]
  /** My pile is being dragged off the circle: the circle shows none. */
  dragging: boolean
  /** On my turn, the chips under my finger as my pile is dragged off the circle to double or split
   * (gestures.ts): my hand's bet, what either puts in; 0 while no drag is under way. */
  offer: number
  /** The mint light under a chaos object, and under my chaos cards while I may play one. */
  lights: { shoe: Mark; glass: Mark; stake: Mark; hand: Mark }
  /** The wave's chaos objects, each grown in (1) or gone (0): the champagne bucket, the white flag (it
   * waves while `flagWave` runs down, and rises by `flagLift` while `flagUp` runs down), the brass blade
   * (`bladeAt` while it moves), the peek mirror, the bell (it swings while `bellSwing` lasts), and under
   * the own-turn rules my gala's brass coupe. */
  objects: WaveObjects
  /** Own-turn rules, by place: the chaos cards whose figure the seat's medallion shows (the last one,
   * and how many more). */
  marks: string[][]
  /** The label cells whose words changed since they were last engraved. */
  dirty: Set<number>
}

export interface WaveObjects {
  bucket: number
  coupe: number
  flag: number
  flagLift: number
  flagWave: number
  flagUp: number
  blade: number
  bladeAt: { p: Vec3; yaw: number } | null
  mirror: number
  bell: number
  bellSwing: number
}

/** The lamp's colour: the house's, and the gala's warmer gold. */
export const LAMP_HOUSE: Vec3 = [1.0, 0.86, 0.66]
export const LAMP_GALA: Vec3 = [1.0, 0.8, 0.5]
/** How long the white flag stays up when I surrender (the mockup's: up in 0.3 s, down from 1.6 s in 0.5 s). */
export const FLAG_UP = 2.1
/** How far the flag has risen with `up` seconds of its lift left. */
export function flagLiftAt(up: number): number {
  if (up <= 0) return 0
  const t = FLAG_UP - up
  if (t < 0.3) { const v = t / 0.3 - 1; return 1 + 3 * v ** 3 + 2 * v ** 2 } // back.out(2)
  return up < 0.5 ? (up / 0.5) ** 2 : 1
}
/** The faint mint a five-card hand keeps while it lies fanned. */
export const FIVE_MINT = 0.15
/** The Divisão livre's blade at rest: across my circle's lower right, pointing up the rail. */
export const BLADE_YAW = 0.62

export function createTable(layout: Layout, model: TableModel): Table21 {
  const light = (): Mark => ({ x: 0, z: 0, r: 0.9, kind: 2, k: 0, keep: true })
  return {
    layout, model, dial: { on: false, text: '', ang: 0 }, glass: 0, curse: false, tokens: [], tokenFly: [], tray: [],
    circle: 0, tosses: [], dragging: false, offer: 0, open: false, picked: null, ask: null, read: null, lights: { shoe: light(), glass: light(), stake: light(), hand: light() },
    marks: [],
    objects: { bucket: 0, coupe: 0, flag: 0, flagLift: 0, flagWave: 0, flagUp: 0, blade: 0, bladeAt: null, mirror: 0, bell: 0, bellSwing: 0 }, dirty: new Set(),
  }
}

/** A chip tossed from the tray into my circle: it arcs, lands with a clack, hops and settles. */
export interface Toss {
  d: number
  /** Its cell in the chip atlas. */
  den: number
  t: number
  dur: number
  p0: Vec3
  p1: Vec2
  h: number
  pos: Vec3
  q: Quat
  spin: Vec3
  sv: number
  landed: 0 | 1 | 2
}

/** The index of my second pile (a double's second stack, or a split's second hand) among the piles. */
export const secondPile = (w: World): number => w.N
/** My piles in order: my circle, the stack beside it, then the small circles of a free split's hands 2 to 4. */
export const myPileSlots = (w: World): number[] => [0, w.N, w.N + 1, w.N + 2, w.N + 3]
/** The pile my hand h's chips lie in, once I split: my circle for the first; the stack beside it for a
 * split's second hand, or under the Divisão livre each hand after the first in its own small circle. */
export const handPile = (w: World, m: TableModel, h: number): number => (h === 0 ? 0 : m.rules.freeSplit ? w.N + h : secondPile(w))
/** The piles a hand of mine pays into and loses from: a single hand's bet and its double's stack, or a
 * split hand's own. */
export const handPiles = (w: World, m: TableModel, h: number): number[] => ((m.seats[0]?.hands.length ?? 0) > 1 ? [handPile(w, m, h)] : [0, secondPile(w)])

/* ---------- card keys ---------- */
export const dealerKey = (k: number) => `d:${k}`
export const handKey = (seat: number, hand: number, k: number) => `s${seat}:${hand}:${k}`
export const chaosKey = (j: number) => `x${j}`
export const STAKE_KEY = 'stake'
/** A card in play that I read (another player's, a rule of the table's, the Draft's). */
export const READ_KEY = 'read'

/** The Curinga's joker as the server sends it. */
export const JOKER = '**'
/** A face's atlas cell: a card, a chaos card, or the Curinga's joker with what it counts on its index. */
export const faceCell = (code: string, joker = 11): number => (code === JOKER ? jokerCell(joker) : cardCell(code, CHAOS_IDS))
/** What a joker's index shows, from its cell. */
export const jokerValueOf = (cell: number): number => cell - jokerCell(1) + 1

/** The card object of a key, claimed fresh: its moves killed, its face set (a joker's index at
 * `joker`), at full light. */
export function cardOf(w: World, key: string, code: string | null, chaos = false, joker = 11): CardObj {
  let c = w.cards.get(key)
  if (!c) {
    c = { key, code, cell: 52, back: 52, p: [0, 0, 0], q: Q.id(), s: 1, vis: false, alpha: 1, gold: 0, mint: 0, burn: 0, bend: 0, light: 0, moves: [], gen: 0 }
    w.cards.set(key, c)
  }
  for (const mv of c.moves) mv.kill()
  c.moves = []
  c.gen++
  c.code = code
  c.back = chaos ? cardCell('chaosBack') : cardCell('back')
  c.cell = code === null ? c.back : faceCell(code, joker)
  Object.assign(c, { vis: true, alpha: 1, gold: 0, mint: 0, burn: 0, bend: 0 })
  return c
}
/** The Curinga's joker keeps a faint mint once it lies in its hand. */
export const JOKER_MINT = 0.25
/** The Carta virada's hole card: a mint rim when it lies open, frosted glass for my eyes only. */
export function holeLooks(o: CardObj, look: HoleLook | null): void {
  if (look === 'mint') o.mint = 1
  if (look === 'frost') { o.burn = 1; o.mint = 0.8 }
}
export const put = (c: CardObj, pose: Pose) => { c.p = [...pose.p]; c.q = [...pose.q]; c.s = pose.s; c.light = pose.light }

/* ---------- the poses ---------- */
/** The crupiê's k-th card of n in its box; the Draft's card takes the box's left corner. The drunk
 * dealer's cards land askew (`skew`: along x, along z, and a turn). */
export function dealerPose(c: Layout, k: number, n: number, up: boolean, stake: boolean, bust: boolean, skew: readonly [number, number, number] | null = null): Pose {
  const ds = c.S.dealer, dw = CARD_W * ds
  const room = stake ? 0.8 : 0, boxW = c.box[2] - c.box[0] - 0.3 - room, cx = c.dealer.cards[0] + room / 2
  let st = dw + 0.08
  if (n > 1 && dw + (n - 1) * st > boxW) st = (boxW - dw) / (n - 1)
  const [sx, sz, sy] = skew ?? [0, 0, 0]
  return { p: [cx + (k - (n - 1) / 2) * st + sx, 0.004 + k * 0.003, c.dealer.cards[1] + sz], q: up ? yawQ(0.015 + sy) : downQ(-0.02 + sy), s: ds, light: bust ? -0.4 : 0.1 }
}

/** The peek's tilt: the hole card's edge on the crupiê's side rises by this much (radians). */
export const PEEK_TILT = 0.32
/** The peek's curl: the hole card's sides curl up off the felt, as under a thumb (`cardItem`). */
export const PEEK_BEND = 0.95

/** The peeked hole card: tilted up on the crupiê's side and lifted just enough that the edge on my side
 * stays on the felt (it pivots on it, as a card the house lifts by its far edge does). Measured on the
 * card's corners as its pose turns them, the drunk dealer's skew included, with room for its thickness
 * and for the size it grows by over the felt. */
export function peekPose(base: Pose): Pose {
  const q = Q.mul(Q.axis(1, 0, 0, -PEEK_TILT), base.q)
  const corners = [-1, 1].flatMap((i) => [-1, 1].map((j) => Q.rot(q, [(i * CARD_W) / 2, 0, (j * CARD_L) / 2])[1]))
  const sink = -Math.min(...corners) * base.s
  return { ...base, p: [base.p[0] + 0.04, base.p[1] + sink * 1.1 + 0.01, base.p[2] + 0.07], q }
}

/** A card grows with its height over the felt (seen from above, height reads as size): by `grow` a unit
 * above `from` (`cardItem`). */
export const LIFT = { from: 0.03, grow: 0.32 } as const
/** How far over the felt a moving card's lowest corner stays: its thickness, and a little air. */
const CLEAR = 0.012
const CORNERS: Vec2[] = [[-CARD_W / 2, -CARD_L / 2], [CARD_W / 2, -CARD_L / 2], [-CARD_W / 2, CARD_L / 2], [CARD_W / 2, CARD_L / 2]]

/** The least arc that keeps a card's every corner over the felt on its way between two poses (the
 * arc is a half sine over the way, the turn a slerp by `turn` of the same progress): a card turning
 * over stands on an edge midway and must rise by about half its width, more as it grows with height. */
export function clearArc(from: Pose, to: Pose, turn: (u: number) => number = (u) => u): number {
  let need = 0
  for (let i = 1; i < 24; i++) {
    const u = i / 24, q = Q.slerp(from.q, to.q, turn(u)), s = from.s + (to.s - from.s) * u
    // how far under its middle the lowest corner lies, and the least height for it at that size
    const d = -Math.min(...CORNERS.map(([x, z]) => Q.rot(q, [x, 0, z])[1])) * s
    const y = (CLEAR + d * (1 - LIFT.from * LIFT.grow)) / (1 - d * LIFT.grow)
    need = Math.max(need, (y - (from.p[1] + (to.p[1] - from.p[1]) * u)) / Math.sin(u * PI))
  }
  return need
}

/** How the drunk dealer's k-th card lies askew in a round: the same every time the round is drawn. */
export function dealerSkew(round: number, k: number): [number, number, number] {
  const r = mulberry32(round * 131 + k * 17 + 7)
  return [(r() - 0.5) * 0.2, (r() - 0.5) * 0.14, (r() - 0.5) * 0.6]
}

/** Where a card leaves the shoe. */
export const shoeTop = (c: Layout): Vec3 => [c.shoe[0] - 0.18, 0.3, c.shoe[1] - 0.05]
/** A card shown large on the middle stage under the arcs: the card a bot takes in its turn (a double's lies sideways). */
export function stagePose(c: Layout, sideways = false): Pose {
  const bs = c.S.out * 1.25
  return { p: [0, 0.14, c.stageTop - (CARD_L * bs) / 2], q: yawQ(sideways ? PI / 2 : 0), s: bs, light: 0.2 }
}
/** A chaos card held up on the stage: one I picked, or one a bot plays (at 0.8 of it). */
export function pickPose(c: Layout): Pose {
  const bs = c.S.out * 2.1
  return { p: [0, 0.2, c.stageTop - (CARD_L * bs) / 2], q: yawQ(0), s: bs, light: 0.25 }
}

/** A seat that split plays its two hands out on the stage during its turn, side by side and large (its
 * side column is too short to read two hands); the one being played lit. */
export function splitStagePoses(c: Layout, m: TableModel, place: number): Pose[][] {
  const s = m.seats[place]
  if (!s) return []
  let sc = c.S.out, k = 0.55, gap = 0.5
  const span = () => s.hands.reduce((t, hd) => t + CARD_W * sc + Math.max(0, hd.cards.length - 1) * CARD_W * sc * k, 0) + gap * (s.hands.length - 1)
  // the two hands sit under the arcs, just below any side plate they would reach; if they still meet
  // one, the step closes up, then the cards shrink
  let top = stageTop(c, span() / 2, CARD_L * sc)
  const room = stageRoom(c, top, CARD_L * sc)
  if (span() > 2 * room - 0.1) { k = 0.34; gap = 0.3 }
  if (span() > 2 * room - 0.1) sc *= (2 * room - 0.1) / span()
  top = Math.min(top, c.stageTop)
  const cw = CARD_W * sc, ch = CARD_L * sc, st = cw * k
  const playing = m.turn?.place === place ? m.turn.hand : -1
  const widths = s.hands.map((hd) => cw + Math.max(0, hd.cards.length - 1) * st)
  let x = -(widths.reduce((a, b) => a + b, 0) + gap * (s.hands.length - 1)) / 2
  return s.hands.map((hd, h) => {
    const x0 = x
    x += widths[h]! + gap
    return hd.cards.map((_, k2) => {
      const dbl = hd.doubled && k2 === hd.cards.length - 1 && k2 >= 2
      return { p: [x0 + cw / 2 + (dbl ? (k2 - 1) * st + 0.12 : k2 * st), 0.1 + k2 * 0.004, top - ch / 2 - (dbl ? 0.16 : 0)], q: yawQ(dbl ? PI / 2 : 0), s: sc, light: hd.busted ? -0.4 : h === playing ? 0.3 : -0.05 }
    })
  })
}

/** The side plates, each as its box on the felt: x0, x1, z0 (bottom), z1 (top). */
function plateBoxes(c: Layout): [number, number, number, number][] {
  const k = plateK(c.scale)
  return c.places.flatMap((g) => {
    if (!g) return []
    const hw = (PLATE_W * k * g.pk) / 2, hd = (PLATE_D * k * g.pk) / 2
    return [[g.tag[0] - hw, g.tag[0] + hw, g.tag[1] - hd, g.tag[1] + hd] as [number, number, number, number]]
  })
}

/** The top of a band on the middle stage `half` wide each side and `tall` long: under the arcs, moved
 * down below a side plate it would meet. */
export function stageTop(c: Layout, half: number, tall: number): number {
  let top = c.stageTop
  for (let i = 0; i < 4; i++) {
    const hit = plateBoxes(c).filter(([x0, x1, z0, z1]) => x1 > -half && x0 < half && z0 < top && z1 > top - tall)
    if (!hit.length) break
    top = Math.min(...hit.map((b) => b[2])) - 0.06
  }
  return top
}

/** How far from the middle a band of the stage reaches before a side plate level with it (half its free width). */
export function stageRoom(c: Layout, top = c.stageTop, tall = CARD_L * c.S.out): number {
  let room = TABLE_A
  for (const [x0, x1, z0, z1] of plateBoxes(c)) {
    if (z0 > top || z1 < top - tall) continue
    room = Math.min(room, x0 > 0 ? x0 : -x1)
  }
  return room
}

/** A seat's hands lie on the stage: its turn, and it split. */
export const onStageSplit = (m: TableModel, place: number): boolean => place !== 0 && m.turn?.place === place && (m.seats[place]?.hands.length ?? 0) > 1

/** The cards of a seat at a side: turned toward it, one over the next so each jumbo corner shows. The
 * left side reads top to bottom (the newest card lowest), the right bottom to top. A split's second
 * hand steps in from the edge; a double's card lies askew. */
export function seatPoses(c: Layout, m: TableModel, place: number): Pose[][] {
  const g = c.places[place], seat = m.seats[place]
  if (!g || !seat) return []
  const items = seat.hands.flatMap((hd, h) => hd.cards.map((_, k) => ({ h, hd, dbl: hd.doubled && k === hd.cards.length - 1 && k >= 2, off: 0 })))
  const n = items.length
  if (!n) return seat.hands.map(() => [])
  const gaps = items.reduce((t, it, j) => t + (j && it.h !== items[j - 1]!.h ? 1 : 0), 0)
  let st = g.step
  // a double's card lies askew: when it is the column's newest it needs its corner's room at that end
  const poke = items[n - 1]!.dbl ? (g.Wc / 2) * Math.cos(ASKEW) + (g.Lc / 2) * Math.sin(ASKEW) - g.Wc / 2 : 0
  const room = Math.max(0, g.handRoom - g.Wc - poke)
  // the step from one card to the next; between a split's two hands, 2.2 steps. A full column closes up to fit its room
  const steps = n - 1 + gaps * 1.2
  if (steps * st > room && n > 1) st = room / steps
  let off = 0
  items.forEach((it, j) => { if (j) off += st * (it.h !== items[j - 1]!.h ? 2.2 : 1); it.off = off })
  const last = items[n - 1]!.off, q0 = yawQ(g.side < 0 ? PI / 2 : -PI / 2)
  const out: Pose[][] = seat.hands.map(() => [])
  items.forEach((it, j) => {
    const z = g.side < 0 ? g.firstTop - g.Wc / 2 - it.off : g.firstTop - g.Wc / 2 - poke - (last - it.off)
    out[it.h]!.push({
      p: [g.cardX - (it.h ? g.side * 0.24 : 0), 0.006 + j * 0.003, z],
      q: it.dbl ? Q.mul(yawQ(g.side < 0 ? -ASKEW : ASKEW), q0) : q0, s: g.sc, light: it.hd.busted || seat.eliminated ? -0.4 : 0.1,
    })
  })
  return out
}

/** My cards: one hand large and whole; a split's two hands slid apart, the one being played a little
 * lifted and lit. A double's card lies sideways across the two. */
export function myPoses(c: Layout, m: TableModel): Pose[][] {
  const hs = m.seats[0]?.hands ?? []
  if (hs.length === 1 && hs[0]!.five) {
    // five cards under the Regra dos cinco: the hand opens into a fan, the middle card highest
    const hd = hs[0]!, ms = c.S.me, R = 2.3, n = hd.cards.length, cx = c.my.cards[0] - 0.1, cz = c.my.cards[1] - R + 0.06
    return [hd.cards.map((_, k) => {
      const a = (k - (n - 1) / 2) * 0.16
      return { p: [cx + Math.sin(a) * R, 0.006 + k * 0.004, cz + Math.cos(a) * R], q: yawQ(-a), s: ms, light: 0.22 }
    })]
  }
  if (hs.length <= 1) {
    const hd = hs[0]
    if (!hd) return []
    const n = hd.cards.length, ms = c.S.me, mw = CARD_W * ms
    const x0 = c.my.cards[0] - (mw / 2 + 0.06), xr = c.X(298) - mw / 2
    let st = mw + 0.12
    if (n > 2) st = Math.min(st, (xr - x0) / (n - 1))
    return [hd.cards.map((_, k) => {
      const dbl = hd.doubled && k === 2
      return { p: [dbl ? x0 + st * 0.5 + 0.08 : x0 + k * st, 0.006 + k * 0.004, c.my.cards[1] - (dbl ? 0.2 * ms : 0)], q: yawQ(dbl ? PI / 2 : 0), s: ms, light: hd.busted ? -0.4 : 0.15 }
    })]
  }
  if (hs.length > 2) return manyPoses(c, m)
  const ms = c.S.me * 0.8, mw = CARD_W * ms
  return hs.map((hd, h) => {
    const cx = c.X(h ? 262 : 186), n = hd.cards.length, avail = 72 / PX
    const st = n > 1 ? Math.min(mw * 0.62, (avail - mw) / (n - 1)) : 0, x0 = cx - ((n - 1) * st) / 2
    const active = m.turn?.place === 0 && m.turn.hand === h
    return hd.cards.map((_, k) => {
      const dbl = hd.doubled && k === 2
      return {
        p: [dbl ? cx : x0 + k * st, 0.006 + k * 0.004 + (active ? 0.06 : 0), c.my.cards[1] - (dbl ? 0.2 * ms : 0)] as Vec3,
        q: yawQ(dbl ? PI / 2 : 0), s: ms, light: hd.busted ? -0.4 : active ? 0.32 : -0.05,
      }
    })
  })
}

/** Three or four hands of mine (a free split): the waiting ones small on a row above my band, in order,
 * each with its plate above it. A row too wide for its room closes its cards up to a third of a card,
 * then shrinks them. */
export interface RowSlot { h: number; x0: number; cx: number; st: number; sc: number }
export function rowSlots(c: Layout, m: TableModel): RowSlot[] {
  const hs = m.seats[0]?.hands ?? [], play = myHandInPlay(m)
  const { l, r } = c.row
  const others = hs.map((_, h) => h).filter((h) => h !== play && !hs[h]!.surrendered)
  if (!others.length) return []
  const extra = others.reduce((a, h) => a + Math.max(0, hs[h]!.cards.length - 1), 0)
  let sc = c.row.sc, cw = CARD_W * sc, gap = 0.22, st = cw * 0.55
  const span = () => others.length * cw + extra * st + gap * (others.length - 1)
  if (span() > r - l) st = Math.max(cw * 0.3, (r - l - others.length * cw - gap * (others.length - 1)) / extra)
  if (span() > r - l) { const k = (r - l) / span(); sc *= k; cw *= k; st *= k; gap *= k }
  let x = Math.min(Math.max(c.row.x - span() / 2, l), r - span())
  return others.map((h) => { const w = cw + Math.max(0, hs[h]!.cards.length - 1) * st, at = { h, x0: x, cx: x + w / 2, st, sc }; x += w + gap; return at })
}
/** Three or four hands of mine: the one in play large and whole in my band, the others on the row. */
function manyPoses(c: Layout, m: TableModel): Pose[][] {
  const hs = m.seats[0]!.hands, play = myHandInPlay(m), out: Pose[][] = hs.map(() => [])
  const hd = hs[play]
  if (hd) {
    const n = hd.cards.length, ms = c.S.me, mw = CARD_W * ms
    const x0 = c.my.cards[0] - (mw / 2 + 0.06), xr = c.X(298) - mw / 2
    let st = mw + 0.12
    if (n > 2) st = Math.min(st, (xr - x0) / (n - 1))
    out[play] = hd.cards.map((_, k) => {
      const dbl = hd.doubled && k === 2
      return { p: [dbl ? x0 + st * 0.5 + 0.08 : x0 + k * st, 0.006 + k * 0.004, c.my.cards[1] - (dbl ? 0.2 * ms : 0)], q: yawQ(dbl ? PI / 2 : 0), s: ms, light: hd.busted ? -0.4 : 0.15 }
    })
  }
  for (const sl of rowSlots(c, m)) {
    const h2 = hs[sl.h]!, cw = CARD_W * sl.sc
    out[sl.h] = h2.cards.map((_, k) => {
      const dbl = h2.doubled && k === h2.cards.length - 1 && k >= 2
      return { p: [sl.x0 + cw / 2 + k * sl.st, 0.006 + k * 0.003, c.row.z - (dbl ? 0.12 : 0)], q: yawQ(dbl ? PI / 2 : 0), s: sl.sc, light: h2.busted ? -0.4 : -0.02 }
    })
  }
  return out
}
/** Where my hands' plates lie: above each of a split's two, or above each waiting hand on the row. */
export function myPlateSpots(c: Layout, m: TableModel): { h: number; p: Vec2; s: number }[] {
  const hs = m.seats[0]?.hands ?? []
  if (hs.length === 2) return hs.map((_, h) => ({ h, p: [c.X(h ? 262 : 186), c.my.cards[1] + (CARD_L * c.S.me * 0.8) / 2 + 0.24] as Vec2, s: 0.62 }))
  if (hs.length > 2) return rowSlots(c, m).map((sl) => ({ h: sl.h, p: [sl.cx, c.row.z + (CARD_L * sl.sc) / 2 + 0.16] as Vec2, s: 0.6 }))
  return []
}

/** My hand h's plate: "Mão 2" over its total, lit while it is the one I play. */
export function myPlateSign(m: TableModel, h: number, words: Words): Sign {
  const hd = m.seats[0]!.hands[h]!
  return { ...sign(words.hand(h + 1)), sub: hd.busted ? words.bust(hd.total) : hd.five ? words.five(hd.total) : handLabel(hd, m.target), on: m.turn?.place === 0 && m.turn.hand === h ? 0.7 : 0, dim: hd.busted ? 0.45 : 0 }
}

/** How far the turn's pill steps in from the right, in CSS px: clear of the white flag, or of the right
 * side's last cards when a free split raises it. */
export const PILL_STEP = 86
/** Where the turn's pill stands, in CSS px from the screen's bottom and right (null: its own 10): over
 * my cards; a little higher over a split's plates. A free split raises it over the small circles (two
 * hands) or over the row's plates (three or four), a step in from the right. */
export function pillAt(c: Layout, o: { hands: number; playing: boolean; extra: boolean; flag: boolean }): { bottom: number; right: number | null } {
  const split = o.hands > 1 && o.playing
  const bottom = !split ? c.turnBottom : !o.extra ? c.turnBottomSplit : o.hands > 2 ? c.turnRow : c.turnMini
  return { bottom, right: o.flag || (split && o.extra) ? PILL_STEP : null }
}

/** My chaos cards open as a fan where my cards will fall (bets open: mint backs; a discard: faces up,
 * the new one lit), or lie as a small stack beside my balance during a round. */
export const fanOpen = (m: TableModel): boolean => (m.phase === 'betting' && !(m.seats[0]?.hands.length) && !m.seats[0]?.eliminated) || m.phase === 'discarding'
export function chaosPoses(c: Layout, m: TableModel, balanceChars: number, look: HandLook = SHUT): Pose[] {
  if (m.ownTurn) return handPoses(c, m, look)
  const n = m.myChaos.length, open = fanOpen(m), faces = m.phase === 'discarding'
  const stack = c.stackAt(balanceChars)
  return m.myChaos.map((_, k) => {
    // the card I lifted stands face up on the stage
    if (open && k === look.picked) return pickPose(c)
    if (!open) return { p: [stack[0] + k * 0.05, 0.006 + k * 0.004, stack[1] + k * 0.04], q: downQ(0.08 - k * 0.06), s: 0.6, light: 0 }
    const u = k - (n - 1) / 2, sc = c.S.me * 0.85
    return { p: [c.fan[0] + u * 0.62, 0.01 + k * 0.004, c.fan[1] - Math.abs(u) * 0.08], q: faces ? yawQ(-u * 0.12) : downQ(-u * 0.12), s: sc, light: faces && k === n - 1 ? 0.45 : 0.1 }
  })
}
/** The Draft's card in the crupiê's box (larger under the own-turn rules, to be read from the table). */
export function stakePose(c: Layout, big = false): Pose {
  const { at, s } = big ? c.stakeBig : { at: c.stake, s: 0.8 }
  return { p: [at[0], 0.012, at[1]], q: yawQ(-0.12), s, light: 0.2 }
}
const SHUT: HandLook = { open: false, picked: null, ask: null }

/* ---------- my chips in the circle ---------- */
export const DEN_IDX: Record<Den, number> = { 1: 0, 5: 1, 25: 2, 100: 3, 500: 4 }
/** The most chips a stack shows: from straight above a taller one reads the same. */
const STACK_SHOWN = 24
/** A bet as a casino lays it: one stack, the largest chips at the bottom and the smallest on top. A
 * stack too tall to matter from above shows its top chips and as many of the large ones under them. */
export function stackItems(amount: number, base: Vec2, seed: number): Instance[] {
  const b = breakdown(amount, 'bet')
  const dens: Den[] = []
  for (const d of [500, 100, 25, 5, 1] as Den[]) for (let i = 0; i < b[d]; i++) dens.push(d)
  const shown = dens.length > STACK_SHOWN ? [...dens.slice(0, STACK_SHOWN - 6), ...dens.slice(-6)] : dens
  const rng = mulberry32(seed * 977 + Math.round(amount))
  return shown.map((d, h) => ({ p: [base[0] + (rng() - 0.5) * 0.012, 0.004 + h * CHIP_H, base[1] + (rng() - 0.5) * 0.012], q: yawQ(rng() * 6.28), a: [DEN_IDX[d], 0, 0, 0] }))
}

/** Where the top of a stack of this amount lies (a chip flying to it lands there). */
export function stackTop(amount: number, base: Vec2): Vec3 {
  const b = breakdown(Math.max(0, amount), 'bet')
  const n = Math.min(STACK_SHOWN, Object.values(b).reduce((t, k) => t + k, 0))
  return [base[0], 0.004 + n * CHIP_H + 0.01, base[1]]
}

/** My chips, by `myPileSlots`: my bet and, beside it, a second stack (the double's, or a split's second
 * hand), then a free split's hands 2 to 4 in their small circles. A busted hand's chips went to the
 * house at the bust (spec §5.7); once the match is over its last round is settled. */
export function myPiles(m: TableModel): number[] {
  const me = m.seats[0], out = [0, 0, 0, 0, 0]
  if (!me || m.phase === 'over' || m.phase === 'discarding') return out
  const [a, b] = me.hands
  if (!a) { out[0] = me.bet ?? 0; return out }
  const bare = (h: (typeof me.hands)[number]) => (h.busted || h.surrendered ? 0 : h.bet)
  if (b) { me.hands.forEach((hd, h) => { out[h === 0 ? 0 : m.rules.freeSplit ? h + 1 : 1] = bare(hd) }); return out }
  if (a.busted || a.surrendered) return out
  if (a.doubled) { out[0] = a.bet / 2; out[1] = a.bet / 2 } else out[0] = a.bet
  return out
}

/** A card the model puts on the table: its key, its face (null: a back), and where it lies; a joker
 * with what its index shows. */
export interface CardSpot { key: string; code: string | null; chaos: boolean; cursed: boolean; pose: Pose; joker?: number }

/** Every card of a model and where it lies (the mockup's `allPoses`): the crupiê's (askew while the
 * dealer is drunk), each seat's (a bot that split plays its hands on the stage during its turn), mine,
 * my chaos cards and the Draft's. A card being shown on the middle stage (`onStage`: key to sideways)
 * leaves its column, which closes up without it. */
export function allPoses(c: Layout, m: TableModel, balanceChars: number, onStage: ReadonlyMap<string, boolean> = new Map(), look: HandLook = SHUT): CardSpot[] {
  const out: CardSpot[] = []
  const d = m.dealer, open = d.cards.every((x) => x !== null), bust = open && d.total !== null && d.total > m.target
  // the Carta virada's frosted hole card lies face down with its face behind the glass
  const up = (code: string | null, k: number) => code !== null && !(k === 1 && d.hole === 'frost')
  d.cards.forEach((code, k) => out.push({ key: dealerKey(k), code, chaos: false, cursed: false, pose: dealerPose(c, k, d.cards.length, up(code, k), m.stake !== null, bust, m.drunk ? dealerSkew(m.round, k) : null) }))
  m.seats.forEach((s, place) => {
    const staged = (h: number, k: number) => onStage.has(handKey(s.seat, h, k))
    // the column without the cards on the stage (always the newest of a hand)
    const rest: TableModel = onStage.size ? { ...m, seats: m.seats.map((x, i) => (i !== place ? x : { ...x, hands: x.hands.map((hd, h) => ({ ...hd, cards: hd.cards.filter((_, k) => !staged(h, k)) })) })) } : m
    const poses = place === 0 ? myPoses(c, rest) : onStageSplit(m, place) ? splitStagePoses(c, rest, place) : seatPoses(c, rest, place)
    s.hands.forEach((hd, h) => {
      // a surrendered hand's cards went to the crupiê
      if (hd.surrendered) return
      let j = 0, jk = 0
      hd.cards.forEach((code, k) => {
        const key = handKey(s.seat, h, k)
        const pose = staged(h, k) ? stagePose(c, onStage.get(key)) : poses[h]?.[j++]
        const joker = code === JOKER ? { joker: hd.jokers[jk++] ?? 11 } : {}
        if (pose) out.push({ key, code, chaos: false, cursed: hd.cursedAt === k, pose, ...joker })
      })
    })
  })
  chaosPoses(c, m, balanceChars, look).forEach((pose, j) => out.push({ key: chaosKey(j), code: m.myChaos[j]!, chaos: true, cursed: false, pose }))
  if (m.stake) out.push({ key: STAKE_KEY, code: m.stake, chaos: true, cursed: false, pose: stakePose(c, m.ownTurn) })
  if (look.read) out.push({ key: READ_KEY, code: look.read, chaos: true, cursed: false, pose: readPose(c) })
  return out
}

/* ---------- the whole table ---------- */
const geoAt = (o: Partial<SeatGeo> & { cards: Vec2; bet: Vec2; sign: Vec2 }): SeatGeo => ({
  nx: 0, nz: 1, tx: 1, tz: 0, yaw: 0, stack: o.sign, hg: o.sign, disc: o.sign, blind: o.sign, betAlong: [1, 0], hidePile: true, ...o,
})
const sign = (name: string): Sign => ({ name, sub: '', on: 0, dim: 0, pop: 0, chaos: 0, say: null, rest: null })

/** Lays the world out for a layout: the table's shape, each place, the piles, the camera. */
export function layoutWorld(w: World, c: Layout): void {
  w.phone = true
  w.A = TABLE_A; w.B = c.B; w.exp = TABLE_EXP; w.elev = 90
  w.N = c.seats; w.me = c.me
  w.geo = [
    geoAt({ cards: c.my.cards, bet: [...c.my.circle], sign: c.balance, nz: -1, tx: -1, yaw: PI }),
    ...c.places.slice(1).map((g) => geoAt({ cards: [g!.cardX, g!.firstTop], bet: g!.tag, sign: g!.tag })),
    geoAt({ cards: c.my.cards, bet: [c.my.circle[0] + 0.21, c.my.circle[1]], sign: c.balance }),
    ...c.mini.map((b) => geoAt({ cards: c.my.cards, bet: [...b], sign: c.balance })),
  ]
  const keep = (old: World['piles']['bet'][number] | undefined) => ({ shown: old?.shown ?? 0, key: '', items: null })
  w.piles.bet = w.geo.map((_, i) => keep(w.piles.bet[i]))
  w.piles.stack = w.geo.map(() => ({ shown: 0, key: '', items: null }))
  w.piles.pot = { shown: 0, key: '', items: null }
  w.fixed = {
    board: () => [0, 0], boardS: 1, pot: c.bank, box: c.shoe, boxY: 0, boxYaw: -0.32, burn: c.shoe, muck: c.bank,
    side: [[-9, -0.3, -9], [9, -0.3, -9]], active: () => [0, 0], chaosHand: () => c.stackAt(5),
  }
  w.phoneZ = null
  w.camBase = { cx: 0, cy: 0, scale: c.scale }
}

/** The soft mint light under my chaos cards while I may play one. */
const HAND_LIGHT = 0.16

/** Places a model at rest: every card, pile, plate and chaos object exactly as the view says. */
export function placeModel(w: World, t: Table21, words: Words): void {
  const c = t.layout, m = t.model
  w.N = m.n; w.me = m.me
  if (!m.ownTurn && !fanOpen(m)) t.picked = null
  const used = new Set<string>()
  const lay = (sp: CardSpot): CardObj => { const o = cardOf(w, sp.key, sp.code, sp.chaos, sp.joker); put(o, sp.pose); used.add(sp.key); return o }
  // the crupiê's cards, the seats', mine, my chaos cards and the Draft's
  const d = m.dealer, bust = d.cards.every((x) => x !== null) && d.total !== null && d.total > m.target
  for (const sp of allPoses(c, m, words.format(m.seats[0]?.chips ?? 0).length, new Map(), t)) {
    const o = lay(sp)
    if (sp.cursed) o.burn = -1
    if (sp.key === STAKE_KEY) o.mint = 0.5
    if (sp.key === dealerKey(1)) holeLooks(o, d.hole)
    if (sp.code === JOKER) o.mint = JOKER_MINT
  }
  if (m.ownTurn) {
    for (const k of m.playable) { const o = w.cards.get(chaosKey(k)); if (o) o.mint = PLAYABLE_MINT }
    // the question of which hand a card is for stands over a view that changed nothing of it
    if (t.ask) m.seats[0]?.hands.forEach((hd, h) => hd.cards.forEach((_, k) => Object.assign(w.cards.get(handKey(m.me, h, k)) ?? {}, askLook(t.ask!, h))))
  }
  for (const [key, o] of w.cards) if (!used.has(key)) { for (const mv of o.moves) mv.kill(); w.cards.delete(key) }
  // my hand that stood on five cards keeps a faint mint while it lies fanned
  const foot = m.seats[0]
  if (foot?.hands.length === 1 && foot.hands[0]!.five) foot.hands[0]!.cards.forEach((_, k) => { const o = w.cards.get(handKey(foot.seat, 0, k)); if (o) o.mint = FIVE_MINT })
  // my chips: the bet, and a second stack beside it; while bets are open and the view has no bet of
  // mine yet, the chips I put in my circle (those in the air land on it)
  const local = m.betting && m.seats[0]?.bet === null
  if (!local) { t.circle = 0; t.tosses = []; t.dragging = false }
  const piles = myPiles(m)
  piles[0] = local ? (t.dragging ? 0 : t.circle - t.tosses.reduce((a, f) => a + f.d, 0)) : piles[0]!
  w.geo[0]!.bet = pileBases(c, piles[1]! > 0)[0]
  w.piles.bet.forEach((p) => { p.shown = 0; p.key = '' })
  myPileSlots(w).forEach((i, k) => { const p = w.piles.bet[i]; if (p) p.shown = piles[k]! })
  // the plates: each seat's tag, the crupiê's, a plate per hand of my split (the waiting ones of three or four)
  const signs: (Sign | null)[] = Array.from({ length: LABEL.myHand + 4 }, () => null)
  const say = (i: number, name: string, sub: string, o: Partial<Sign> = {}) => {
    const old = w.signs[i]
    const sg = { ...sign(name), sub, ...o }
    if (!old || old.name !== sg.name || old.sub !== sg.sub || old.chaos !== sg.chaos) t.dirty.add(i)
    signs[i] = sg
  }
  m.seats.forEach((s, place) => {
    if ((t.marks[place] ?? []).join() !== s.marks.join()) t.dirty.add(place)
    t.marks[place] = [...s.marks]
    if (place === 0) return
    say(place, s.name, seatLine(s, m.target, words), { on: m.turn?.place === place ? 0.75 : 0, dim: s.eliminated ? 0.6 : 0, chaos: s.chaos })
  })
  say(LABEL.house, words.house, houseLine(m, words), { dim: bust ? 0.45 : 0 })
  const mine = m.seats[0]!
  for (const { h } of myPlateSpots(c, m)) { const sg = myPlateSign(m, h, words); say(LABEL.myHand + h, sg.name, sg.sub, sg) }
  w.signs = signs
  // the chaos objects
  const dial = { on: m.moving, text: m.moving ? String(m.target) : '', ang: 0 }
  if (dial.on !== t.dial.on || dial.text !== t.dial.text) t.dirty.add(LABEL.house)
  t.dial = dial
  t.glass = m.drunk ? 1 : 0
  t.objects.bucket = m.rules.gala && !m.ownTurn ? 1 : 0
  t.objects.coupe = m.rules.gala && m.ownTurn ? 1 : 0
  t.objects.flag = m.rules.surrender ? 1 : 0
  // the blade lies at its place (one in flight lands there)
  t.objects.blade = m.rules.freeSplit ? 1 : 0
  t.objects.bladeAt = null
  t.objects.mirror = m.rules.mirror ? 1 : 0
  t.objects.bell = m.rules.joker ? 1 : 0
  t.objects.bellSwing = 0
  if (!m.rules.surrender) Object.assign(t.objects, { flagLift: 0, flagWave: 0, flagUp: 0 })
  t.tokenFly = []
  t.curse = m.cursed
  t.tokens = m.seats.flatMap((s, place) => {
    if (!s.insurance) return []
    const at = place === 0 ? (s.hands.length > 1 ? c.seguroSplit : c.seguro) : c.places[place]!.token
    return [{ place, p: [at[0], 0.02, at[1]] as Vec3, s: place === 0 ? 1.5 : 1.1, q: yawQ(0.3 + place), alpha: 1 }]
  })
  t.tray = m.betting ? c.tray.map((tr) => ({ den: tr.den, p: tr.p, n: mine.chips >= tr.den ? 5 : 0, pop: 0 })) : []
  const L = t.lights
  Object.assign(L.shoe, { x: c.shoe[0], z: c.shoe[1], k: t.curse ? 0.55 : 0 })
  Object.assign(L.glass, { x: c.glass[0], z: c.glass[1], k: t.glass * 0.5 })
  const stake = stakePose(c, m.ownTurn).p
  Object.assign(L.stake, { x: stake[0], z: stake[2], k: m.stake ? 0.4 : 0 })
  const at = m.seats[0]?.hands.length ? c.stack : c.stackBet
  Object.assign(L.hand, { x: at[0], z: at[1], k: m.ownTurn && m.playable.length && !handOpen(m, t) ? HAND_LIGHT : 0 })
  // the lamp leans to whoever acts
  const lamp = w.lamp, turn = m.turn
  if (turn?.place === 0) { lamp.tx = 0; lamp.tz = -2.4 }
  else if (turn) { const g = c.places[turn.place]!; lamp.tx = g.tag[0] * 0.3; lamp.tz = g.tag[1] * 0.3 }
  else { lamp.tx = 0; lamp.tz = 0.3 }
  lamp.x = lamp.tx; lamp.z = lamp.tz
  // the gala warms it toward gold
  lamp.tcol = [...(m.rules.gala && !m.ownTurn ? LAMP_GALA : LAMP_HOUSE)]
  lamp.col = [...lamp.tcol]
}

/** Where a chaos object stands: the mirror by the crupiê's medallion, or under the own-turn rules, whose
 * Carta virada is one player's, by my circle. */
export const objectSpot = (t: Table21, k: keyof Layout['objects']): Vec2 => t.layout.objects[k === 'mirror' && t.model.ownTurn ? 'myMirror' : k]

/** A card's half sizes on the felt. */
export const cardHalf = (s: number): Vec2 => [(CARD_W * s) / 2, (CARD_L * s) / 2]
