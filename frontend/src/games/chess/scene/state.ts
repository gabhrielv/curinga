/** The chess scene's state: what stands on the table, the camera, the light and the effects in
 * flight. Squares are kept as they are drawn (file 0 on the left, rank 0 at the bottom, from the
 * viewer's side): for Black the board turns half a turn, and `V` maps a drawn square to a real one
 * and back (it is its own inverse). */

import { HEIGHT } from '../render/models'
import type { Sprite, Vec3 } from '../render/Renderer'

export type Color = 'w' | 'b'
/** The last three come with a card: they also leap as the knight does. */
export type PieceType = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king' | 'chancellor' | 'archbishop' | 'amazon'
export type ModelType = PieceType | 'wall' | 'armorF' | 'armorB'

/** What can crack and break: a piece, or something a card built. */
export interface Body {
  type: ModelType
  color: Color
  x: number
  y: number
  z: number
  sx: number
  sy: number
  dx: number
  k?: number
  state: 'board' | 'flying' | 'gone'
  pose: 'stand' | 'lie'
  frac?: Fracture
  /** Its material (a piece's comes from its colour), and the light in its cracks. */
  mat?: number
  crackCol?: Vec3
  crackW?: number
  /** The piece it goes with (a plate of its armour). */
  on?: ScenePiece
}

/** Something a card built on a square: it rises out of the board over its own floor, cracks as its turns run
 * out (`cracks`: how many times it has), and falls. */
export interface Prop extends Body { f: number; r: number; type: 'wall'; floor: Ground; rise: number; left: number; cracks: number }

/** The plates round a shielded piece: how far they have closed, the replies left, and the near half once it
 * has cracked. */
export interface Armor { k: number; left: number; split: Body | null }

export interface ScenePiece extends Body {
  id: number
  type: PieceType
  f: number // drawn file
  r: number // drawn rank
  alpha: number
  vis: number // eased toward 0 while the Fog hides it
  burn: number
  gray: number
  lift: number
  dust: number
  frost: number
  frozen: boolean
  tintCol: [number, number, number]
  tintA: number
  rot: number
  /** Changed for a time: what it goes back to, and in how many turns. */
  temp: { back: PieceType; left: number } | null
  armor: Armor | null
  /** How far it went down while something else is chosen (0 to 1). */
  dim: number
  smolder?: boolean
  burning?: boolean
  dusting?: boolean
}

export interface Lying {
  type: PieceType
  color: Color
  x: number
  y: number
  z: number
  alpha: number
  mint: boolean
  rot: number
  count: number
  /** Captured pieces still on their way here (flying, breaking, burning): they count on arrival. */
  pending: number
  bump: number
}

/** The grounds of the board's shader. A card announces one (the first three), and it becomes the other. */
export const GROUND = { lavaNext: 3, iceNext: 4, wallNext: 5, lava: 1, ice: 2, stone: 6 } as const
export type Ground = (typeof GROUND)[keyof typeof GROUND]
/** p: how far it has come in (0 to 1). preview: a square I marked for my card, not announced yet. */
export interface Terrain { f: number; r: number; type: Ground; p: number; dying?: boolean; preview?: boolean }
/** A mint light on a square: chosen for a card, or marked by one on the table. */
export interface Light { f: number; r: number; k: number; dying: boolean }

export interface Particle {
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  g: number; drag: number
  life: number; age: number
  size: number; size1: number | null
  col: [number, number, number, number]
  kind: number
  rot: number; spin: number; streak: number
  floor: number | null
  seed: number
  fade?: 'in-out' | 'late' | 'flicker'
  overlay?: boolean
  dust?: boolean
}

export type ParticleInit = Partial<Particle>

export interface FractureCell { poly: [number, number][]; c: [number, number] }
export interface FractureLine { p0: [number, number]; p1: [number, number]; thr: number; w: number }
export interface Fracture { cells: FractureCell[]; lines: FractureLine[] }

export interface Shard {
  cell: FractureCell
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  rot: number; spin: number
  life: number; age: number
  sc: number
}
export interface ShardGroup { spr: Sprite; mat: number; color: Color; gray: number; list: Shard[]; z: number }
export interface Crack { p: Body; spr: Sprite; lines: FractureLine[]; prog: number }
export interface Wave { x: number; y: number; r: number; s: number }
export interface GroundRing { x: number; z: number; ground: number; r: number; a: number; col: [number, number, number] }
export interface SandPile { x: number; z: number; r: number; a: number; col: [number, number, number] }

export interface Layout { W: number; H: number; S: number; ox: number; oy: number; vTop: number; vBot: number }
export interface Bands { oppTop: number; capOpp: number; capMe: number; meTop: number }

/** One row of the score book: white's and black's moves (null: not played yet; '…': hidden). */
export type BookRow = [string | null, string | null]
export interface BookEvent { after: number; text: string }

export interface SceneState {
  spr: Record<string, Sprite>
  sprBy: Record<number, Record<string, Sprite>>
  pieces: ScenePiece[]
  lying: Lying[]
  time: number
  ts: number // the time scale (hit-stop and slow motion)
  slow: number
  trauma: number
  cam: { zoom: number; fx: number; fy: number; roll: number }
  lamp: { x: number; y: number; z: number; lean: number; i: number }
  post: {
    bloom: number; sat: number; expo: number; bars: number; vig: number
    spotK: number; spot: [number, number, number]
    fl: { r: number; g: number; b: number; a: number; decay: number }
    dark: number; sweep: number; grayAll: number
  }
  waves: Wave[]
  parts: Particle[]
  shards: ShardGroup[]
  cracks: Crack[]
  rings: GroundRing[]
  terrain: Terrain[]
  lights: Light[]
  props: Prop[]
  /** A card's own colours over the squares, a wave from the side (1 mine, -1 theirs) of whoever played it. */
  hue: { front: number; dir: 1 | -1; k: number; edge: number; dark: Vec3; light: Vec3; colors: object | null }
  /** Crowns let into two ranks (as drawn): how deep they are cut, the light in them, and the light they are
   * going to (null: they are going away). */
  crown: { ranks: [number, number]; cut: number; lit: number; goal: number | null }
  /** What may be chosen on the board ("f:r", and as one bit a square for the shader), and how far the rest is dimmed. */
  pick: { on: boolean; lit: Set<string>; bits: [number, number]; k: number }
  /** A piece drawn as another while I look at what a card offers. */
  look: { f: number; r: number; type: PieceType } | null
  piles: SandPile[]
  fog: { v: number }
  cere: { v: number }
  buttons: Record<Color, number>
  ck: { hit: number; side: Color }
  clock: Record<Color, number> // seconds left
  running: Color | null
  moves: BookRow[]
  hidden: Set<string> // "row:col" of moves hidden by the Fog
  events: BookEvent[]
  opening: string
  result: { score: string; why: string } | null
  /** The end-of-match review, as the book writes it (null: none yet). */
  review: { chances: number[]; marks: (string | null)[]; lines: string[] } | 'pending' | null
  /** The seed checked against the commitment in this browser (null: not yet). */
  verified: boolean | null
  ink: number
  inkTarget: 'move' | 'event' | 'result'
  sel: ScenePiece | null
  legal: LegalMark[]
  last: [[number, number], [number, number]] | null
  check: { f: number; r: number; k: number } | null
  reduced: boolean
  phone: boolean
  layout: Layout | null
  bands: Bands | null
  dpr: number
  fr: number // the frame's width around the board, in squares
  elev: number
  lowFx: boolean
  boardKey: string
  hudDim: number
  sealPiece: ScenePiece | null
}

/** A legal destination of the selected piece: drawn file and rank, whether it takes, and the
 * server's move (`from`, `to` as named squares; `lands` where an Ice slide ends it). */
export interface LegalMark {
  f: number
  r: number
  cap: boolean
  from: string
  to: string
  lands: string
  promotion: string | null
}

export function createState(reduced: boolean, phone: boolean): SceneState {
  return {
    spr: {}, sprBy: {}, pieces: [], lying: [], time: 0, ts: 1, slow: 1, trauma: 0,
    cam: { zoom: 1, fx: 0, fy: 0, roll: 0 },
    lamp: { x: 4.0, y: 7.6, z: 3.5, lean: 3.5, i: 1.25 },
    post: { bloom: 0.9, sat: 1.0, expo: 1.12, bars: 0, vig: 0.55, spotK: 0, spot: [0, 0, 100], fl: { r: 1, g: 0.95, b: 0.85, a: 0, decay: 2 }, dark: 0, sweep: 0, grayAll: 0 },
    waves: [], parts: [], shards: [], cracks: [], rings: [], terrain: [], lights: [], props: [],
    hue: { front: -1, dir: 1, k: 0, edge: 0, dark: [0, 0, 0], light: [0, 0, 0], colors: null }, crown: { ranks: [-1, -1], cut: 0, lit: 0, goal: null },
    pick: { on: false, lit: new Set(), bits: [0, 0], k: 0 }, look: null, piles: [], fog: { v: 0 }, cere: { v: 0 },
    buttons: { w: 0, b: 0.11 }, ck: { hit: 0, side: 'w' },
    clock: { w: 0, b: 0 }, running: null,
    moves: [], hidden: new Set(), events: [], opening: '', result: null, review: null, verified: null, ink: 1, inkTarget: 'move',
    sel: null, legal: [], last: null, check: null,
    reduced, phone, layout: null, bands: null, dpr: 1, fr: phone ? 0.14 : 0.62, elev: 46, lowFx: false,
    boardKey: '', hudDim: 0, sealPiece: null,
  }
}

export const FILES = 'abcdefgh'
export const H_TYPE = HEIGHT
export const VAL: Record<PieceType, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0, chancellor: 8, archbishop: 7, amazon: 12 }
export const KIND_TYPE: Record<string, PieceType> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king', c: 'chancellor', a: 'archbishop', z: 'amazon' }
/** The letter the server gives each kind of piece. */
export const TYPE_KIND = Object.fromEntries(Object.entries(KIND_TYPE).map(([kind, type]) => [type, kind])) as Record<PieceType, string>
/** What a piece is for good: one a card changed for a time counts as what it was once it is off the board. */
export const ownType = (p: Pick<ScenePiece, 'type' | 'temp'>): PieceType => p.temp?.back ?? p.type
/** How the captured pieces lie on the table (a Chanceler or an Arcebispo is one only for a time: neither ever does). */
export const ORDER: PieceType[] = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'amazon']
/** How many pieces of glass (or stone, or brass) each breaks into. */
export const CELLS: Record<ModelType, number> = {
  king: 14, queen: 11, rook: 9, bishop: 9, knight: 9, pawn: 7, chancellor: 10, archbishop: 10, amazon: 12, wall: 8, armorF: 9, armorB: 6,
}
export const GOLD: [number, number, number] = [1.0, 0.78, 0.36]
export const CLOCK_AT = { x: 11.05, z: 4.55 }
export const BOOK_AT = { cx: -3.30, cz: 4.02, hw: 2.36, hd: 3.52 }
