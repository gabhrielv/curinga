/** Every object's pose at rest, and the whole table placed at once from a model (a new match, a
 * snap after a backlog, reduced motion). From the mockup's `seatCardPose`, `boardPose`, `sync`,
 * `turn` and `leanLamp`. */

import { baseId, isUpgraded } from '../../kit/cardId'
import { cellOf, waitsForBoard } from '../faces'
import { Q, type Quat, type Vec2, type Vec3 } from '../../kit/render/math'
import type { SeatModel, TableModel } from './model'
import { type CardObj, faceQ, type World } from '../../kit/scene/world'
import { DESK_SLOTS, PHONE_SLOTS } from './layout'

export interface Pose { p: Vec3; q: Quat; s: number; light?: number }

const PI = Math.PI
export const yawQ = (y: number): Quat => Q.axis(0, 1, 0, y)
/** Face down, turned by a yaw. */
export const downQ = (y: number): Quat => Q.mul(Q.axis(0, 1, 0, y), Q.axis(0, 0, 1, PI))

/** A card object by key (`s<seat>:<k>` a hole card, `b<k>` a board card, `x<k>` an active chaos
 * card, `h<j>` one of my chaos cards), made the first time. */
export function cardObj(w: World, key: string): CardObj {
  let c = w.cards.get(key)
  if (!c) {
    c = { key, code: null, cell: 52, back: 52, p: [w.fixed.box[0], 0.22, w.fixed.box[1]], q: downQ(0), s: 1, vis: false, alpha: 1, gold: 0, mint: 0, burn: 0, bend: 0, light: 0, moves: [], gen: 0 }
    w.cards.set(key, c)
  }
  return c
}

/** Puts a card back into play: whatever its last life left running (a toss, a fade, a slide) stops,
 * so it cannot hide or move the card now. */
export function claim(c: CardObj): CardObj {
  for (const m of c.moves) m.kill()
  c.moves = []
  c.gen++
  c.alpha = 1
  return c
}

/** Gives a card its face (a card code) or its back (null). */
export function setFace(c: CardObj, code: string | null): void {
  c.code = code
  c.cell = code ? cellOf(code) : 52
  c.back = 52
}

/** Gives a chaos card its face (null: one I do not see) over the chaos back, an improved one's its own.
 * `played`: on the table, where a Coringa is the joker itself. */
export function setChaosFace(c: CardObj, id: string | null, played = false): void {
  setFace(c, id !== null && played && baseId(id) === 'poker.wild_card' ? 'joker' : id)
  c.back = cellOf(id !== null && isUpgraded(id) ? 'chaosBack+' : 'chaosBack')
}

/** Where a card leaves the box from: on its lid. */
export const boxTop = (w: World): Vec3 => [w.fixed.box[0], 0.24 + w.fixed.boxY, w.fixed.box[1]]

/** The k-th card of the discard pile (the Troca's cards, the Queima's burns), face down, each a little
 * higher and askew. On the desktop, the burn pile, a step to the felt's edge from the street's burns (a
 * large bet of the seat beside it reaches that far); the phone has no felt to spare, so the card lies
 * under the box with a corner showing below its front. From the mockup's `pilePose`, set where nothing
 * touches it at any size (fit.test), its jitter fixed per card. */
export function pilePose(w: World, k: number, askew: number): Pose {
  if (w.phone) {
    const b = w.fixed.box
    return { p: [b[0] - 0.25 - k * 0.03, 0.012 + k * 0.004, b[1] - 0.38 - k * 0.03], q: downQ(0.2 + askew * 0.5 + k * 0.1), s: 0.86 }
  }
  const b = w.fixed.burn
  const jitter = (((k * 7) % 5) / 4 - 0.5) * 0.3
  return { p: [b[0] - 0.18 - k * 0.015, 0.01 + k * 0.003, b[1] - 0.02 - k * 0.01], q: downQ(jitter + askew), s: 0.92 }
}

/** The Raio-X's k-th card, slid half out of the box, raised on its lid: on the desktop out of its left
 * side (the mockup's `halfOutPose`), on the phone out of its front, clear of the board and the plates;
 * a second card a step down the screen, so the corner with each one's index shows (on the phone the lower
 * one, so the first is on top; on the desktop the upper one). */
export function halfOutPose(w: World, k: number): Pose {
  const t = boxTop(w)
  if (w.phone) return { p: [t[0], t[1] + 0.016 - k * 0.006, t[2] - 0.3 - k * 0.3], q: Q.mul(Q.axis(1, 0, 0, 0.1), downQ(0.06 * k)), s: 1 }
  return { p: [t[0] - 0.5, t[1] + 0.01 + k * 0.006, t[2] - 0.1 - k * 0.3], q: Q.mul(Q.axis(0, 0, 1, -0.1), downQ(-0.06 * k)), s: 1 }
}

/** How askew a pile card lies: a swapped card a little, a burned one more (the mockup's). */
export const PILE_ASKEW = { swap: 0.2, burn: 0.42 } as const

/** The six-seat layout's place (1 to 5) a drawn place stands at: the mockup's spots are by those. */
function sixPlace(w: World, place: number): number {
  if (w.phone) return PHONE_SLOTS[6]!.indexOf(w.geo[place]?.slot ?? '') + 1
  return DESK_SLOTS[w.geo.length]?.[place - 1] ?? place
}

type Kind = 'net' | 'step'
/** Where a seat's Rede and Degrau stand (a seat holds at most one of each): swept over every seat count,
 * button, hourglass and screen size so that neither touches anything (DESIGN.md §10). Mine on the felt
 * itself, the net left of my cards and the step right of them on the desktop, both above them on the
 * phone; another's from its cards, by the six-seat layout's place (on the phone the high seats' stand
 * above their cards: on a short phone the board leaves no felt below them). */
const SPOT: Record<'desktop' | 'phone', { me: Record<Kind, Vec2>; seat: Record<number, Record<Kind, Vec2>> }> = {
  desktop: {
    me: { net: [-1.17, -1.6], step: [1.67, -2.0] },
    seat: {
      1: { net: [0.8, 0.65], step: [1.97, -0.4] },
      2: { net: [1.08, -0.31], step: [1.25, 0.04] },
      3: { net: [-1.05, -0.05], step: [-1.12, 0.35] },
      4: { net: [-0.53, -0.76], step: [-1.4, -1.61] },
      5: { net: [-0.8, 0.65], step: [-2.07, 0.45] },
    },
  },
  phone: {
    me: { net: [2.25, -3.3], step: [-1.7, -3.5] },
    seat: {
      1: { net: [-0.26, -0.74], step: [-0.6, -0.64] },
      2: { net: [0.35, 1.1], step: [-0.4, 1.15] },
      3: { net: [1.0, 0.25], step: [0.59, 0.65] },
      4: { net: [0, 1.25], step: [0.4, 1.3] },
      5: { net: [0.26, -0.74], step: [0.3, -1.14] },
    },
  },
}

export function objectSpot(w: World, place: number, kind: Kind): Vec2 {
  const t = SPOT[w.phone ? 'phone' : 'desktop']
  if (place === 0 && w.me !== null) return [...t.me[kind]]
  const g = w.geo[place]!
  const o = t.seat[sixPlace(w, place)]?.[kind] ?? (kind === 'net' ? [0.8, 0] : [1.3, 0])
  return [g.cards[0] + o[0], g.cards[1] + o[1]]
}

/** A stood object's size: mine read at a glance, another's small. */
export function objectScale(w: World, place: number, kind: Kind): number {
  if (place === 0 && w.me !== null) return (kind === 'step' ? 1.7 : 1.35) * (w.phone ? 1.05 : 0.85)
  return kind === 'step' ? 0.95 * (w.phone ? 0.7 : 1) : 0.8 * (w.phone ? 0.78 : 1)
}

/** A stood object at rest: on the felt at its spot, turned a little toward its owner. */
export function objectPose(w: World, kind: Kind, place: number): Pose {
  const [x, z] = objectSpot(w, place, kind)
  return { p: [x, 0.004, z], q: yawQ(place === 0 ? -0.18 : -(w.geo[place]?.yaw ?? 0) * 0.5), s: objectScale(w, place, kind) }
}

/** The Degrau's words leave the felt. */
export function dropChaosWords(w: World): void {
  for (const s of w.stamps) if (s.chaos) s.stamp.dispose()
  w.stamps = w.stamps.filter((s) => !s.chaos)
}

/** The Mordaça's ribbon tied round the pot. */
export function ribbonPose(w: World): Pose {
  return { p: [w.fixed.pot[0], 0, w.fixed.pot[1]], q: Q.id(), s: w.phone ? 1.45 : 1.35 }
}

/** The k-th of a seat's n hole cards: mine large and face up; another seat's face down, side by
 * side; a shown hand turned up toward me. */
export function seatCardPose(w: World, place: number, k: number, n: number, faceUp: boolean, mine: boolean): Pose {
  const g = w.geo[place]!
  const m = Math.max(2, n)
  const u = m === 2 ? (k ? 0.5 : -0.5) : k - 1 // -1, 0, 1 for three
  if (place === 0 && mine) {
    if (w.phone) {
      const sp = m === 2 ? 1.1 : 0.95, sc = m === 2 ? 1.55 : 1.32, cx = g.cards[0] + (m === 2 ? 0 : 0.1)
      return { p: [cx + u * sp, 0.55 + k * 0.01, g.cards[1]], q: Q.mul(yawQ(-u * 0.12), faceQ(w, 0.82)), s: sc, light: 1.15 }
    }
    // three (Três cartas) sit a little right, clear of my chaos cards on the left
    const sp = m === 2 ? 0.9 : 0.76, cx = g.cards[0] + (m === 2 ? 0 : 0.2)
    return { p: [cx + u * sp, 0.012 + k * 0.004, g.cards[1]], q: yawQ(-u * 0.12), s: m === 2 ? 1.15 : 1.05, light: 0.15 }
  }
  // on the phone every seat's cards lie side by side across the screen, upright to me
  const flat = w.phone || g.flatCards || place === 0
  const [cx, cz] = flat ? [1, 0] : [g.tx, g.tz]
  const yaw = flat ? 0 : g.yaw
  // shown cards turn upright to me and lie side by side with a gap, on every layout
  if (faceUp) {
    // three shown cards (Três cartas) lie a little smaller and closer, still apart, so the hand keeps its seat's felt;
    // on the phone two shown cards draw larger, to be read
    if (m === 2) return { p: [g.cards[0] + (k ? 1 : -1) * (w.phone ? 0.39 : 0.36), 0.01 + k * 0.004, g.cards[1]], q: yawQ(0), s: w.phone ? 1.15 : 1 }
    return { p: [g.cards[0] + u * 0.56, 0.01 + k * 0.004, g.cards[1]], q: yawQ(0), s: 0.8 }
  }
  const off = m === 2 ? (k ? 0.17 : -0.13) : u * 0.2
  return { p: [g.cards[0] + cx * off, 0.006 + k * 0.004, g.cards[1] + cz * off], q: downQ(yaw + (m === 2 ? (k ? 0.12 : -0.08) : u * 0.14)), s: 0.92 }
}

/** Where the Espiã's loupe rests: over the card it saw (`seen`, places in the hand), or over the first; with
 * two of them, by their lower edge, both indexes in sight. */
export function loupeOver(w: World, place: number, seen: readonly number[], n: number): Vec3 {
  const over = (seen.length ? seen : [0]).map((k) => seatCardPose(w, place, k, n, true, false).p)
  const mid = (i: 0 | 2) => over.reduce((t, p) => t + p[i], 0) / over.length
  return [mid(0), 0.32, mid(2) - (over.length > 1 ? 0.5 : 0)]
}

/** The loupe a boss holds over one of my cards: along the card, over its middle and lower right, its handle
 * out of it, so that the corner with the rank and the suit stays mine to read. */
export function peekPose(w: World, k: number, n: number): Pose {
  const card = seatCardPose(w, 0, k, n, false, true)
  const off = Q.rot(card.q, [0.1 * card.s, 0.16, 0.12 * card.s])
  return { p: [card.p[0] + off[0], card.p[1] + off[1], card.p[2] + off[2]], q: Q.mul(card.q, yawQ(-0.9)), s: 0.62 * card.s }
}

export function boardPose(w: World, k: number, inverted: boolean): Pose {
  const [x, z] = w.fixed.board(k)
  return { p: [x, 0.004, z], q: yawQ(inverted ? PI : 0), s: w.fixed.boardS }
}

/** An active chaos card in the fan beside the pot: three places, more stack on the third. */
export function activePose(w: World, k: number): Pose {
  const [x, z] = w.fixed.active(Math.min(k, 2))
  return { p: [x, 0.012 + k * 0.004, z], q: yawQ(0.15 - Math.min(k, 2) * 0.12), s: 0.85 }
}

/** One of my chaos cards: on the felt beside my hand (desktop), standing between my balance and my cards (phone). */
export function chaosHandPose(w: World, j: number): Pose {
  const [x, z] = w.fixed.chaosHand(j)
  return w.phone
    ? { p: [x, 0.45, z], q: Q.mul(Q.axis(0, 1, 0, -0.08 * j), faceQ(w, 0.82)), s: 0.78 }
    : { p: [x, 0.008, z], q: Q.axis(0, 1, 0, -0.12 - j * 0.06), s: 0.82 }
}

export function discPose(w: World, which: 'dealer' | 'sb' | 'bb', place: number): Vec3 {
  const g = w.geo[place]!
  return which === 'dealer' ? [g.disc[0], 0, g.disc[1]] : [g.blind[0], 0, g.blind[1]]
}

/** Where the hourglass stands for a place, or null where it does not show (the phone shows it only on my turn; nobody's with no clock). */
export function hourglassSpot(w: World, place: number): Vec3 | null {
  if (!w.clock) return null
  const g = w.geo[place]!
  if (w.phone) return place === 0 ? [g.hg[0], 0.31, g.hg[1]] : null
  // desktop: on the leather rail beside the player's plate, so it never hides anything on the felt
  const t = g.t ?? -PI / 2
  const near = place !== 0 && g.nz < -0.3
  const arc = Math.hypot(w.A * Math.sin(t), w.B * Math.cos(t))
  const dt = (place === 0 ? 2.0 : near ? 1.75 : 1.3) / arc
  const o = near ? 0.55 : 0.39
  const rail = (a: number) => {
    const c = Math.cos(a), s = Math.sin(a)
    let nx = c / w.A, nz = s / w.B
    const l = Math.hypot(nx, nz)
    nx /= l; nz /= l
    return { x: w.A * c + nx * o, z: w.B * s + nz * o }
  }
  const a1 = rail(t + dt), a2 = rail(t - dt)
  // me: to the right of my cards; every other seat: toward the middle of the table, clear of its plate
  const pick = Math.abs(Math.abs(a1.x) - Math.abs(a2.x)) < 0.05 ? (a1.x > a2.x ? a1 : a2) : Math.abs(a1.x) < Math.abs(a2.x) ? a1 : a2
  return [pick.x, 0.55, pick.z]
}

/** The lamp leans a third of the way toward whoever must act. */
export function leanTo(w: World, place: number | null): Vec2 {
  const g = place === null ? undefined : w.geo[place]
  if (!g) return [0, 0.3]
  const k = w.phone ? 0.3 : 0.4
  return [g.sign[0] * k, g.sign[1] * k + (w.phone ? 0 : 0.1)]
}

/** `spied`: whose cards I spied; the ones I saw lie face up. */
function placeSeatCards(w: World, s: SeatModel, mine: boolean, spied: boolean): void {
  s.cards.forEach((code, k) => {
    const c = claim(cardObj(w, `s${s.seat}:${k}`))
    const seen = spied && code !== null
    const faceUp = s.shown || seen
    const pose = seatCardPose(w, s.place, k, s.cards.length, faceUp, mine)
    setFace(c, code)
    Object.assign(c, { p: pose.p, q: pose.q, s: pose.s, light: pose.light ?? 0, vis: true, gold: 0, burn: 0, bend: 0, mint: seen ? 0.5 : 0 })
    // a spied card lies turned up, clear of its partner; without its face (another's spy) it stays down
    if (seen) c.p = [pose.p[0], 0.012, pose.p[2]]
    if (!code) c.q = seatCardPose(w, s.place, k, s.cards.length, false, false).q
  })
}

/** The whole table at rest, exactly as the model says. */
export function placeModel(w: World, m: TableModel): void {
  w.me = m.me
  // every card at rest leaves the table; one still leaving (a fold's toss) finishes on its own
  for (const c of w.cards.values()) {
    if (c.moves.some((m) => m.isActive())) continue
    claim(c); c.vis = false; c.gold = 0; c.mint = 0; c.burn = 0; c.bend = 0; c.light = 0
  }
  for (const s of m.seats) {
    const mine = m.me !== null && s.seat === m.me
    const spied = m.spied?.seat === s.seat
    if (!mine && !s.shown && s.cards.length > 1 && (spied || m.spiedSeats.includes(s.seat))) {
      // a spied seat's cards lie apart, never one on the other; only the spy sees the spied one's face
      placeSeatCards(w, s, false, spied)
      s.cards.forEach((code, k) => {
        const c = cardObj(w, `s${s.seat}:${k}`)
        const up = seatCardPose(w, s.place, k, s.cards.length, true, false)
        c.p = [up.p[0], spied && code ? 0.012 : 0.006, up.p[2]]
      })
    } else placeSeatCards(w, s, mine, false)
  }
  m.board.forEach((code, k) => {
    const c = claim(cardObj(w, `b${k}`))
    const pose = boardPose(w, k, m.inverted)
    setFace(c, code)
    Object.assign(c, { p: pose.p, q: pose.q, s: pose.s, vis: true })
  })
  // the discard pile: the Queima's singed cards, with a thin mint line; the desktop keeps the Troca's too
  let k = 0
  for (const p of m.pile) {
    if (w.phone && !p.singed) continue
    const c = claim(cardObj(w, `pile${k}`))
    const pose = pilePose(w, k, p.singed ? PILE_ASKEW.burn : PILE_ASKEW.swap)
    setFace(c, null)
    Object.assign(c, { p: pose.p, q: pose.q, s: pose.s, vis: true, burn: p.singed ? -1 : 0, mint: p.singed ? 0.45 : 0 })
    k++
  }
  // the cards half out of the box: frosted glass with the face for whoever played the card, a back in mint for the others
  m.halfOut.forEach((code, n) => {
    const c = claim(cardObj(w, `ray${n}`))
    const pose = halfOutPose(w, n)
    setFace(c, code)
    Object.assign(c, { p: pose.p, q: pose.q, s: pose.s, vis: true, burn: code ? 2 : 0, mint: code ? 0 : 0.6 })
  })
  // my wilds burn into jokers; another seat's are named on its plate
  w.wildOf = []
  for (const s of m.seats) w.wildOf[s.seat] = s.wilds
  for (const mine of m.seats.find((s) => s.seat === m.me)?.wilds ?? []) {
    const k = m.board.indexOf(mine)
    const c = k >= 0 ? w.cards.get(`b${k}`) : undefined
    if (c) { c.burn = 1; c.mint = 0.65 }
  }
  // the chaos cards played this hand, fanned beside the pot (an active Coringa shows the joker)
  m.active.forEach((id, k) => {
    const c = claim(cardObj(w, `x${k}`))
    setChaosFace(c, id, true)
    const pose = activePose(w, k)
    Object.assign(c, { p: pose.p, q: pose.q, s: pose.s, vis: true, mint: 0.9, light: 0.3 })
  })
  m.myChaos.forEach((id, j) => {
    const c = claim(cardObj(w, `h${j}`))
    setChaosFace(c, id)
    const pose = chaosHandPose(w, j)
    // the Coringa waits for the board (wave 1 spec §11.3): dim, with no mint, until the flop lands
    const waits = waitsForBoard(id, m.board.length)
    Object.assign(c, { p: pose.p, q: pose.q, s: pose.s, vis: true, alpha: waits ? 0.55 : 1, mint: waits ? 0 : 0.25, light: 0.4 })
  })
  // chips: my stack is the balance (no pile); the pot holds what this street's bets have not
  m.seats.forEach((s) => {
    w.piles.stack[s.place]!.shown = s.eliminated ? 0 : s.chips
    w.piles.bet[s.place]!.shown = s.bet
  })
  w.piles.pot.shown = m.pot
  // the discs
  const place = (seat: number | null) => (seat === null ? null : m.seats.find((s) => s.seat === seat)?.place ?? null)
  const disc = (which: 'dealer' | 'sb' | 'bb', seat: number | null) => {
    const d = w.discs[which]
    const at = place(seat)
    d.seat = seat
    d.vis = at === null ? 0 : 1
    if (at !== null) d.p = discPose(w, which, at)
    d.onBet = w.phone && which !== 'dealer'
  }
  disc('dealer', m.button); disc('sb', m.sb); disc('bb', m.bb)
  // the plates
  w.signs = w.geo.map((_, p) => {
    const s = m.seats[p]
    // my own place has no plate (my chips are the balance); a spectator sees seat 0's plate there
    if (!s || (p === 0 && m.me !== null)) return null
    return { name: s.name, sub: '', on: m.deciding === p ? 1 : 0, dim: s.eliminated ? 1 : s.folded ? 0.5 : 0, pop: 0, chaos: s.eliminated ? 0 : s.chaos, say: null, rest: null }
  })
  // the hourglass at the deciding seat; the lamp leans to it
  const hg = m.deciding === null ? null : hourglassSpot(w, m.deciding)
  w.hg.c = hg
  w.hg.vis = hg ? 1 : 0
  w.hg.place = hg ? m.deciding : null
  w.hg.q = Q.id()
  w.hg.level = 1
  const [lx, lz] = leanTo(w, m.deciding)
  Object.assign(w.lamp, { x: lx, z: lz, tx: lx, tz: lz })
  // the inverted hand: the light comes from below
  w.fx.up = m.inverted ? 0.55 : 0
  w.lamp.ti = m.inverted ? 0.55 : 1
  w.lamp.i = w.lamp.ti
  // the loupe rests over the spied seat's cards (any spy's; over what they saw for the spy)
  const target = m.spied?.seat ?? m.spiedSeats.at(-1) ?? null
  const tp = target === null ? undefined : m.seats.find((s) => s.seat === target)
  if (tp && tp.cards.length) {
    const seen = m.spied ? tp.cards.flatMap((code, k) => (code ? [k] : [])) : []
    w.loupe.vis = 1
    w.loupe.lens = 1.6
    w.loupe.p = loupeOver(w, tp.place, seen, tp.cards.length)
    w.loupe.q = Q.axis(0, 1, 0, 0.4)
  } else { w.loupe.vis = 0; w.loupe.lens = 1 }
  // a boss's own loupe stays over the card of mine it sees
  const hole = m.peeked === null ? 0 : m.seats.find((s) => s.seat === m.me)?.cards.length ?? 0
  if (m.peeked !== null && m.peeked < hole) {
    const over = peekPose(w, m.peeked, hole)
    Object.assign(w.peek, { p: over.p, q: over.q, vis: 1, lens: 1.35, size: over.s })
  } else Object.assign(w.peek, { vis: 0, lens: 1 })
  w.mint.k = m.active.length ? 0.55 : 0
  w.mint.p = [0, 1.3, w.B + 0.9]
  // the Mordaça's ribbon round the pot while its cap holds; the Rede's nets and the Degrau's steps by their owners
  const rp = ribbonPose(w)
  Object.assign(w.ribbon, { p: rp.p, q: rp.q, s: rp.s, vis: m.ribbon ? 1 : 0 })
  // the Degrau's words live as long as a step stands (a snap past a hand's end leaves none behind)
  if (!m.objects.some((o) => o.kind === 'step')) dropChaosWords(w)
  w.objects = m.objects.map(({ kind, place: at }) => {
    const pose = objectPose(w, kind, at)
    return { kind, place: at, p: pose.p, q: pose.q, s: pose.s, vis: 1 }
  })
}
