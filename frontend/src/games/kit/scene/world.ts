/** The poker table's world (the approved mockup's `W`): where every object on the table is, the
 * light, the effects in flight. Places are drawn seats: place 0 is me (or seat 0 for a spectator),
 * then clockwise. Distances are table units (a card is 0.62 wide). */

import type { Stamp } from '../render/frame'
import type { Quat, Vec2, Vec3 } from '../render/math'
import { mulberry32, Q } from '../render/math'
import type { PileItems } from './piles'

export interface SeatGeo {
  /** The rail's outward normal and tangent at the seat. */
  nx: number
  nz: number
  tx: number
  tz: number
  yaw: number
  sign: Vec2
  cards: Vec2
  stack: Vec2
  bet: Vec2
  betAlong?: Vec2
  stackAlong?: Vec2
  hg: Vec2
  disc: Vec2
  blind: Vec2
  /** My chips are the HUD's balance: no pile is drawn for me. */
  hidePile?: boolean
  /** The seat's hidden cards lie side by side, square to me. */
  flatCards?: boolean
  slot?: string
  /** The seat's angle on the oval (desktop): where its hourglass stands on the rail. */
  t?: number
}

export interface Fixed {
  board(k: number): Vec2
  /** The board's cards' size (the phone's are larger: they are what everyone reads). */
  boardS: number
  pot: Vec2
  box: Vec2
  boxY: number
  boxYaw: number
  burn: Vec2
  muck: Vec2
  /** The side tables (desktop): left (the ashtray), right (the glass). */
  side: [Vec3, Vec3]
  /** Where an active chaos card lies in the fan beside the pot (k: 0, 1, 2; more stack on 2). */
  active(k: number): Vec2
  /** Where my j-th chaos card lies (desktop: on the felt beside my hand; phone: standing). */
  chaosHand(j: number): Vec2
}

/** A card on the table: a hole card (`s<seat>:<k>`), a board card (`b<k>`), a chaos card. Reused
 * hand after hand by its key. */
export interface CardObj {
  key: string
  /** Its face when known to me (null: I only see its back). */
  code: string | null
  cell: number
  back: number
  p: Vec3
  q: Quat
  s: number
  vis: boolean
  alpha: number
  gold: number
  mint: number
  burn: number
  bend: number
  light: number
  /** A move in progress on this card (killed when the card is claimed again). */
  moves: { kill(): void; isActive(): boolean; progress(): number }[]
  /** Its life count: a toss that ends after the card was put back into play leaves it alone. */
  gen: number
}

export interface Pile {
  shown: number
  key: string
  items: PileItems | null
}

export interface Disc { p: Vec3; q: Quat; vis: number; seat: number | null; onBet?: boolean }

export interface Sign {
  name: string
  /** The line under the name (chips, or a word for a moment). */
  sub: string
  /** Its seat's turn: the portrait glows. */
  on: number
  /** Folded or out: the plate dims. */
  dim: number
  pop: number
  /** Chaos card backs engraved at its right end. */
  chaos: number
  /** A word engraved over the chips for a while ("Aumenta 180", "Curinga 7♦", a hand's name). */
  say: string | null
  /** A word that stays for the hand under those moments' words (a bot's Coringa: "Curinga 7♦"). */
  rest: string | null
}

export interface Hourglass { p: Vec3; c: Vec3 | null; q: Quat; level: number; vis: number; place: number | null; warn: number }
export interface Loupe { p: Vec3; q: Quat; vis: number; lens: number }
/** A wave 1 object on the felt: the Mordaça's ribbon round the pot, a Rede's net or a Degrau's step. */
export interface FeltObj { p: Vec3; q: Quat; s: number; vis: number }
/** A Rede's net or a Degrau's step by its owner's cards (a seat holds at most one of each). */
export interface StoodObj extends FeltObj { kind: 'net' | 'step'; place: number }

/** A chip in flight from one pile to another: it takes its value off the source when it leaves and
 * adds it to the target when it lands. */
export interface Flyer {
  /** The chip's colour (0..4: 1, 5, 25, 100, 500). */
  den: number
  /** The value it carries. */
  v: number
  /** Time since it left (negative: waiting its turn). */
  t: number
  dur: number
  arc: number
  p0: Vec3
  p1: Vec3
  spin: Vec3
  spinV: number
  started: boolean
  src: Pile | null
  dst: Pile | null
  onLand(): void
}

export interface Leaf {
  p: Vec3
  v: Vec3
  q: Quat
  /** Its tumble: an axis and a speed. */
  w: Vec3
  ws: number
  s: number
  age: number
  life: number
  seed: number
  flutter: number
  landed: boolean
  fadeAt: number | null
  offT: number | null
  /** A rain from high above (it may cross the plates on its way down). */
  high: boolean
}

export interface Part {
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  g: number
  drag: number
  life: number
  age: number
  size: number
  grow?: number
  /** Smoke only: the mint light of chaos smoke (the frame's particle g). */
  mintK?: number
  col: Vec3
  kind: number
  seed: number
  stretch?: boolean
}

export interface StampObj {
  text: string
  stamp: Stamp
  p: Vec3
  size: number
  aspect: number
  alpha: number
  /** The bevel's light run (0 to 1). */
  k: number
  /** Squash on landing. */
  sq: number
  tilt: number
  rot: number
  danger: number
  cere: number
  /** Burned into the felt (a flush's suit). */
  flat: boolean
  y0: number
  /** The brass turned chaos mint (0 to 1): the Degrau's stepped hand. */
  mint: number
  /** A mint line across the word, its drawn length (0 to 1): the Degrau's struck hand. */
  strike: number
  /** A chaos card's word that stays until the hand ends (the Degrau's names). */
  chaos?: boolean
}

export interface Mark {
  x: number
  z: number
  r: number
  /** 1 warm light, 2 mint, 3 a dent ring, 4 a lifted card's shadow. */
  kind: number
  k: number
  /** Kept when a new hand clears the felt. */
  keep?: boolean
  /** A chaos card's mint glow (it leaves when the card does). */
  chaos?: boolean
  /** The mint light under an option of the choice I am making (it leaves when the choice closes). */
  pick?: string
}

export interface Fx {
  trauma: number
  punch: number
  zoom: number
  roll: number
  dim: number
  up: number
  sat: number
  expo: number
  bloom: number
  bars: number
  /** 0 to 1: how much the vignette leaves the bottom strip alone. */
  vigLow: number
  spot: Vec3 | null
  spotK: number
  focus: Vec2 | null
  focusK: number
}

export interface Lamp { x: number; z: number; tx: number; tz: number; i: number; ti: number; col: Vec3; tcol: Vec3 }

/** One beat of a win or a ceremony ("arc", "fountain", "name"...); `sig` marks the hand's signature. */
export interface Beat { step: string; sig?: boolean; cards?: string[]; text?: string; at?: Vec3 }

export interface World {
  phone: boolean
  reduced: boolean
  /** Whoever decides has a time to do it: the hourglass stands by them. */
  clock: boolean
  /** Skipping: everything staged lands at once (a tap, or my turn behind a long staging). */
  instant: boolean
  /** The felt's semi-axes and the outline's exponent (2 an oval, 5 the phone's rounded rectangle). */
  A: number
  B: number
  exp: number
  elev: number
  /** Seats at the table. */
  N: number
  /** The viewer's seat (null: a spectator, drawn from seat 0). */
  me: number | null
  geo: SeatGeo[]
  fixed: Fixed
  /** On the phone: the top band's z and my cards' z. */
  phoneZ: { top: number; myZ: number } | null
  cards: Map<string, CardObj>
  piles: { stack: Pile[]; bet: Pile[]; pot: Pile }
  discs: { dealer: Disc; sb: Disc; bb: Disc }
  hg: Hourglass
  loupe: Loupe
  /** The loupe a run's boss holds over a card of mine (poker); `size` against the spy's. */
  peek: Loupe & { size: number }
  /** The Mordaça's ribbon round the pot (poker). */
  ribbon: FeltObj
  /** The Rede's nets and the Degrau's steps by their owners' cards (poker). */
  objects: StoodObj[]
  signs: (Sign | null)[]
  flyers: Flyer[]
  leaves: Leaf[]
  parts: Part[]
  stamps: StampObj[]
  marks: Mark[]
  /** Ripples of the image: x, y (CSS px), radius, strength. */
  waves: { x: number; y: number; r: number; a: number }[]
  /** The effects' own random stream (seeded: tests see the same table every run). */
  rng: () => number
  lamp: Lamp
  fx: Fx
  mint: { p: Vec3; k: number }
  /** Each seat's wild card (by seat), as the table marks it. */
  wildOf: (string | null)[]
  /** The camera the layout fits, before the effects move it. */
  camBase: { cx: number; cy: number; scale: number }
  time: number
  timeScale: number
  cigarTip: Vec3 | null
  smokeT: number
  /** The beats of each win and ceremony, recorded when set (the tests read it). */
  trace: Beat[] | null
  /** Where the chips I drag up to raise stand (null: no drag). */
  dragChips: Vec3 | null
}

export function createWorld(o: { phone: boolean; reduced: boolean; clock?: boolean }): World {
  return {
    phone: o.phone,
    reduced: o.reduced,
    clock: o.clock ?? true,
    instant: false,
    A: 5.5, B: 3.1, exp: 2, elev: 45, N: 0, me: null,
    geo: [],
    fixed: {
      board: (k) => [-1.36 + k * 0.68, 0.6], boardS: 1, pot: [0, 0], box: [0, 0], boxY: 0, boxYaw: 0, burn: [0, 0], muck: [0, 0],
      side: [[0, 0, 0], [0, 0, 0]], active: () => [0, 0], chaosHand: () => [0, 0],
    },
    phoneZ: null,
    cards: new Map(),
    piles: { stack: [], bet: [], pot: { shown: 0, key: '', items: null } },
    discs: {
      dealer: { p: [0, 0, 0], q: Q.id(), vis: 0, seat: null },
      sb: { p: [0, 0, 0], q: Q.id(), vis: 0, seat: null },
      bb: { p: [0, 0, 0], q: Q.id(), vis: 0, seat: null },
    },
    hg: { p: [0, 0, 0], c: null, q: Q.id(), level: 1, vis: 0, place: null, warn: 0 },
    loupe: { p: [0, 0, 0], q: Q.id(), vis: 0, lens: 1 },
    peek: { p: [0, 0, 0], q: Q.id(), vis: 0, lens: 1, size: 1 },
    ribbon: { p: [0, 0, 0], q: Q.id(), s: 1, vis: 0 },
    objects: [],
    signs: [],
    flyers: [], leaves: [], parts: [], stamps: [], marks: [], waves: [], rng: mulberry32(1),
    lamp: { x: 0, z: 0.3, tx: 0, tz: 0.3, i: 1, ti: 1, col: [1.0, 0.86, 0.66], tcol: [1.0, 0.86, 0.66] },
    fx: { trauma: 0, punch: 0, zoom: 0, roll: 0, dim: 0, up: 0, sat: 1, expo: 1, bloom: 0.14, bars: 0, vigLow: 0, spot: null, spotK: 0, focus: null, focusK: 0 },
    mint: { p: [0, 1.4, 0], k: 0 },
    wildOf: [],
    camBase: { cx: 0, cy: 0, scale: 100 },
    time: 0,
    timeScale: 1,
    cigarTip: null,
    smokeT: 0,
    trace: null,
    dragChips: null,
  }
}

/** The quaternion that turns a thing lying flat to face the camera. */
export const faceQ = (w: World, lean = 1): Quat => Q.axis(1, 0, 0, (((w.elev - 90) * Math.PI) / 180) * lean)
/** A word floating at height y shows on screen over the felt y·cos/sin further back. */
export const liftZ = (w: World, y: number): number => (y * Math.cos((w.elev * Math.PI) / 180)) / Math.sin((w.elev * Math.PI) / 180)

/** A seat's drawn place: place 0 is the viewer's seat, then clockwise. */
export const placeOfSeat = (w: World, seat: number): number => (seat - (w.me ?? 0) + w.N) % w.N
