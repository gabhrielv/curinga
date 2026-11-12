/** Where every seat's things lie, for two to six seats, on the desktop's oval and on the phone's
 * screen-filling table (spec F2 §7.2, §7.3, §7.10), from the approved mockup's footprint search. */

import type { PokerView } from '../../../net/protocol'
import type { Camera } from '../../kit/render/Renderer'
import type { Vec2 } from '../../kit/render/math'
import type { SeatGeo, World } from '../../kit/scene/world'

export const DESK = { a: 5.5, b: 3.1, exp: 2, elev: 45 } as const
/** The phone: the camera at 62°; `refB` the felt's depth its layout was searched at; on a shorter screen the camera
 * looks from lower (down to `minElev`) so the felt keeps that depth. */
export const PHONE = { a: 3.0, exp: 5, elev: 62, minB: 5.6, refB: 7.58, minElev: 45 } as const

/** Seats on the phone, clockwise from me: left low, left high, the top, right high, right low. */
export const PHONE_SLOTS: Record<number, string[]> = { 2: ['T'], 3: ['LH', 'RH'], 4: ['LL', 'T', 'RL'], 5: ['LL', 'LH', 'RH', 'RL'], 6: ['LL', 'LH', 'T', 'RH', 'RL'] }
/** The desktop with fewer than six: the others take some of the six places the footprint search
 * placed (clockwise from me: 1 left low, 2 left high, 3 the top, 4 right high, 5 right low). */
export const DESK_SLOTS: Record<number, number[]> = { 2: [3], 3: [2, 4], 4: [1, 3, 5], 5: [1, 2, 4, 5], 6: [1, 2, 3, 4, 5] }

/** Seats in drawn order: mine first (seat 0 for a spectator), then clockwise (seat + 1 on my left). */
export function seatOrder(view: Pick<PokerView, 'seats' | 'you'>): number[] {
  const n = view.seats.length
  const start = view.you?.seat ?? 0
  return Array.from({ length: n }, (_, i) => (start + i) % n)
}

/** A seat's drawn place. */
export function placeOf(n: number, me: number | null, seat: number): number {
  return (seat - (me ?? 0) + n) % n
}

type Geo = Omit<SeatGeo, 'nx' | 'nz' | 'tx' | 'tz' | 'yaw'>

function mk(sign: Vec2, nx: number, nz: number, more: Partial<Geo>): SeatGeo {
  // tangent along the rail, clockwise
  return { nx, nz, tx: -nz, tz: nx, yaw: Math.atan2(nx, nz), sign, cards: sign, stack: sign, bet: sign, hg: sign, disc: sign, blind: sign, ...more }
}

/** Lays out the table for `seats` seats on a stage of this size (the phone's table height follows it). */
export function layoutWorld(w: World, seats: number, stage: { w: number; h: number }): void {
  const n = Math.max(2, Math.min(6, seats))
  w.N = n
  w.geo = []
  if (w.phone) {
    // the whole screen is the table: a rounded rectangle whose leather rail is the screen's frame
    w.exp = PHONE.exp; w.A = PHONE.a
    const scale = stage.w / (2 * (w.A + 0.5))
    // a screen shorter than the layout's (the browser's bars take some of it): the camera lowers until the felt fits
    const rad = Math.PI / 180, fits = stage.h / scale / (2 * (PHONE.refB + 0.5))
    const S = Math.max(Math.sin(PHONE.minElev * rad), Math.min(Math.sin(PHONE.elev * rad), fits))
    w.elev = S >= Math.sin(PHONE.elev * rad) ? PHONE.elev : Math.asin(S) / rad
    w.B = Math.max(PHONE.minB, stage.h / scale / (2 * S) - 0.5)
    phoneSeats(w, n)
  } else {
    w.elev = DESK.elev; w.exp = DESK.exp; w.A = DESK.a; w.B = DESK.b
    deskSeats(w, n)
  }
  w.fixed = w.phone ? {
    // the board drawn large, a little right of the middle so the box stands clear of it against the left rail;
    // the fan of active chaos cards under its right end
    board: (k) => [0.17 + (k - 2) * 0.89, 1.3], boardS: 1.35, pot: [0.0, -0.1], box: [-2.52, 1.05], boxY: 0, boxYaw: 0, burn: [-2.52, 1.05], muck: [0.0, -1.0],
    side: [[-9, -0.3, -9], [9, -0.3, -9]],
    active: (k) => [1.45 - k * 0.1, 0.25 - k * 0.02],
    chaosHand: (j) => [-0.5 - j * 0.1, (w.phoneZ?.myZ ?? 0) + 0.3],
  } : {
    // the card box stands on the far rail; the burn pile lies on the felt beside the board
    board: (k) => [-1.36 + k * 0.68, 0.6], boardS: 1, pot: [-0.23, -0.8], box: [2.0, 1.6], boxY: 0, boxYaw: 0, burn: [-2.82, 0.65], muck: [-1.0, -0.25],
    side: [[-6.1, -0.18, -3.5], [6.1, -0.18, -3.5]],
    // active chaos cards lie in the middle, beside the pot, fanned away from it when more than one is live;
    // my chaos cards lie left of my hand, the second a step lower (both placed by a footprint search over a full table)
    active: (k) => [-1.3 - k * 0.11, -0.3 + k * 0.02],
    chaosHand: (j) => [-1.65 - j * 0.12, -2.4 - j * 0.1],
  }
  const pile = () => ({ shown: 0, key: '', items: null })
  w.piles = { stack: w.geo.map(pile), bet: w.geo.map(pile), pot: pile() }
  w.signs = w.geo.map(() => null)
  w.wildOf = w.geo.map(() => null)
}

function phoneSeats(w: World, n: number): void {
  const B = w.B
  const myZ = -B + 2.85
  // footprints found with a search over the whole felt at B = refB (a 390 x 795 stage; a shorter one lowers the camera
  // to keep it): on a taller phone the top group moves up with the top edge and the bottom group down with my band;
  // the middle (board, pot) stays
  const up = (z: number) => z + (B - PHONE.refB)
  const dn = (z: number) => z + (myZ + PHONE.refB - 2.85)
  const mid = (z: number) => z
  w.phoneZ = { top: up(5.38), myZ }
  type T = Record<'sign' | 'cards' | 'stack' | 'bet' | 'hg' | 'disc' | 'blind', Vec2> & { betAlong: Vec2 }
  const LOW: T = { sign: [-2.3, -1.38], cards: [-0.84, -2.21], stack: [-2.25, -2.36], bet: [-1.0, -1.1], betAlong: [0, 1], hg: [0, -1.5], disc: [-1.1, -0.25], blind: [-1.0, -1.1] }
  const HIGH: T = { sign: [-2.3, 3.8], cards: [-0.85, 2.4], stack: [-2.25, 2.5], bet: [-1.12, 3.11], betAlong: [1, 0], hg: [-2.0, 1.5], disc: [-0.27, 3.1], blind: [-1.12, 3.11] }
  // the top seat's cards a little right of its plate and its chips a step left of them, clear of each other when shown
  // and of a narrow phone's larger plates
  const TOP: T = { sign: [0, 5.38], cards: [0.59, 4.35], stack: [-0.82, 4.31], bet: [0.2, 3.55], betAlong: [1, 0], hg: [1.35, 3.6], disc: [1.55, 5.0], blind: [0.2, 3.55] }
  const seatOf = (t: T, side: number, f: (z: number) => number): SeatGeo => {
    const at = (v: Vec2): Vec2 => (side > 0 ? [-v[0], f(v[1])] : [v[0], f(v[1])])
    const o = { sign: at(t.sign), cards: at(t.cards), stack: at(t.stack), bet: at(t.bet), hg: at(t.hg), disc: at(t.disc), blind: at(t.blind), betAlong: t.betAlong }
    return { ...mk(o.sign, side < 0 ? -1 : side > 0 ? 1 : 0, side ? 0 : 1, o), stackAlong: [0, -1] }
  }
  const slot: Record<string, () => SeatGeo> = {
    LL: () => seatOf(LOW, -1, mid), LH: () => seatOf(HIGH, -1, up), T: () => seatOf(TOP, 0, up), RH: () => seatOf(HIGH, 1, up), RL: () => seatOf(LOW, 1, mid),
  }
  // me: my cards stand in my band at the bottom; my chips are the balance (no pile drawn); my bet, the hourglass,
  // the button and a blind above my cards
  w.geo.push(mk([0, -B + 0.4], 0, -1, {
    cards: [0.85, myZ], stack: [0.95, myZ + 1.2], bet: [0.22, dn(-3.05)], betAlong: [1, 0], hg: [-0.53, dn(-3.3)], disc: [1.59, dn(-3.24)], blind: [0.22, dn(-3.05)], hidePile: true,
  }))
  for (const k of PHONE_SLOTS[n] ?? PHONE_SLOTS[6]!) w.geo.push({ ...slot[k]!(), slot: k })
  for (const g of w.geo) g.yaw = Math.atan2(g.nx, g.nz)
}

function deskSeats(w: World, n: number): void {
  w.phoneZ = null
  const A = w.A, B = w.B
  const ellipse = (t: number) => {
    const c = Math.cos(t), s = Math.sin(t)
    let nx = c / A, nz = s / B
    const l = Math.hypot(nx, nz)
    nx /= l; nz /= l
    return { x: A * c, z: B * s, nx, nz }
  }
  const tangent = (t: number): Vec2 => { const tx = -A * Math.sin(t), tz = B * Math.cos(t), l = Math.hypot(tx, tz); return [tx / l, tz / l] }
  // the six places, then the ones this table uses
  const six: SeatGeo[] = []
  for (let k = 0; k < 6; k++) {
    let t = ((-90 - (k * 360) / 6) * Math.PI) / 180
    // the seats on my side sit a little nearer me, leaving felt between them and the far seats' bets
    if (k && Math.sin(t) < -0.3) t += ((Math.cos(t) < 0 ? 1 : -1) * 6 * Math.PI) / 180
    const e = ellipse(t)
    const [tx, tz] = tangent(t)
    // "along" runs mirrored on the left half, so both sides of the table are laid out alike
    const mir = e.x < -0.01 ? -1 : 1
    const at = (o: number, along = 0): Vec2 => [e.x - e.nx * o + tx * along * mir, e.z - e.nz * o + tz * along * mir]
    // the sign stands on the rail; on the near side it steps out onto the wood, so it never hides the seat's chips
    const near = e.nz < -0.3 && k !== 0
    const g: SeatGeo = { t, nx: e.nx, nz: e.nz, tx, tz, yaw: Math.atan2(e.nx, e.nz), sign: [e.x + e.nx * (near ? 1.2 : 0.42), e.z + e.nz * (near ? 1.2 : 0.42)], ...(near
      // a seat on my side: its cards and chips sit further in
      ? { stack: at(1.2, -1.05), cards: at(1.55, 0.2), bet: at(2.2, -0.55), hg: at(1.3, 1.45), disc: at(1.75, 1.2), blind: at(2.35, 0.35) }
      // the heap stands well inside the cushion, never sinking into the rail
      : { stack: at(1.2, 1.2), cards: at(0.95, -0.65), bet: at(1.85, 0), hg: at(1.25, -1.55), disc: at(2.0, 1.35), blind: at(1.95, 0.8) }) }
    // me: my cards nearer the rail, my bet beside them (never between my cards and the pot); my chips are the balance
    if (k === 0) Object.assign(g, { cards: [-0.35, -B + 0.87], stack: [1.6, -B + 0.95], bet: [1.4, -B + 2.0], betAlong: [1, 0], hg: [-1.05, -B + 1.65], disc: [-1.6, -B + 1.5], blind: [0.95, -B + 2.03], hidePile: true })
    six.push(g)
  }
  // every footprint placed by the mockup's search so that none touches another; the right side mirrors the left
  {
    const T: Record<number, Partial<SeatGeo>> = {
      // my button sits right of my cards, clear of a third card (Três cartas)
      0: { cards: [-0.35, -2.35], stack: [1.49, -2.09], hidePile: true, bet: [1.02, -1.43], betAlong: [1, 0], hg: [-1.3, -1.45], disc: [1.4, -2.45], blind: [1.21, -1.92] },
      1: { cards: [-3.89, -0.9], stack: [-2.6, -1.93], bet: [-2.39, -0.79], betAlong: [1, 0], hg: [-4.0, -1.8], disc: [-3.46, -1.79], blind: [-1.5, -1.15] },
      2: { cards: [-3.28, 1.58], stack: [-4.2, 0.16], bet: [-2.27, 0.43], betAlong: [0, 1], hg: [-2.5, 1.7], disc: [-4.52, 1.31], blind: [-2.71, -0.18] },
      3: { cards: [0.7, 2.17], stack: [-1.3, 2.04], bet: [-0.04, 1.29], betAlong: [1, 0], hg: [1.8, 2.0], disc: [-2.29, 2.1], blind: [1.01, 1.45] },
    }
    const mirror = (t: Partial<SeatGeo>): Partial<SeatGeo> => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, k === 'betAlong' || !Array.isArray(v) ? v : [-(v as Vec2)[0], (v as Vec2)[1]]]))
    T[4] = mirror(T[2]!)
    T[5] = mirror(T[1]!)
    T[5].blind = [1.39, -0.59]
    six.forEach((g, k) => Object.assign(g, T[k], { flatCards: true }))
  }
  w.geo = [six[0]!, ...DESK_SLOTS[n]!.map((k) => six[k]!)]
}

/** The plates' scale: they never draw smaller than a minimum width on screen. */
export function plateScale(w: World, camScale: number): number {
  return w.phone ? Math.max(1.0, 92 / (1.6 * camScale)) : Math.max(1, 150 / (1.6 * camScale))
}

/** Fits the camera to the stage: the phone edge to edge, the desktop's whole oval and its seat signs
 * inside the space the HUD leaves. */
export function fitCamera(w: World, cam: Camera, stage: { w: number; h: number }, hud: { top: number; right: number; bottom: number; left: number }): void {
  const el = (w.elev * Math.PI) / 180, S = Math.sin(el), C = Math.cos(el)
  cam.elev = w.elev
  if (w.phone) {
    // edge to edge: the screen's sides cut the leather, the table centred
    const scale = stage.w / (2 * (w.A + 0.5))
    Object.assign(cam, { scale, cx: 0, cy: 0 })
    w.camBase = { cx: 0, cy: 0, scale }
    return
  }
  const A = w.A + 1.05, B = w.B + 1.05
  // the seat signs stand on the far rail's crown: their tops set the frame's top
  const left = -A, right = A, bottom = -B * S - 0.45 * C, top = (w.B + 0.45) * S + 1.5
  const aw = stage.w - hud.left - hud.right, ah = stage.h - hud.top - hud.bottom
  const scale = Math.min(aw / (right - left), ah / (top - bottom))
  const ox = (hud.left - hud.right) / 2, oy = (hud.top - hud.bottom) / 2
  const cx = (left + right) / 2 - ox / scale, cy = (bottom + top) / 2 + oy / scale
  Object.assign(cam, { scale, cx, cy })
  w.camBase = { cx, cy, scale }
}
