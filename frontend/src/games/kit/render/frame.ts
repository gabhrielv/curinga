/** Everything one frame of a table draws: the boundary between the scene (which knows the
 * game) and the renderer (which knows only WebGL). The shape is the approved mockup's. */

import type { Quat, Vec2, Vec3, Vec4 } from './math'

export type MeshName =
  | 'table' | 'floor' | 'card' | 'chip' | 'chipLo' | 'disc' | 'blind' | 'token' | 'medal' | 'plate' | 'cardbox'
  | 'hgFrame' | 'hgGlass' | 'sandPile' | 'sandFunnel' | 'tumbler' | 'whisky' | 'ice' | 'ashtray' | 'cigarette'
  | 'sidetable' | 'loupe' | 'lens' | 'leaf' | 'stamp'
  | 'bucket' | 'coupe' | 'flagStaff' | 'flagCloth0' | 'flagCloth1' | 'flagCloth2' | 'flagCloth3' | 'flagCloth4' | 'flagCloth5' | 'blade' | 'mirror' | 'bell'
  | 'step' | 'net' | 'ribbon'

/** One instance of a mesh: position, uniform scale, rotation and two free vec4s the shader reads by
 * material.
 * - A card: a = [face cell, back cell, bend, light], b = [alpha, gold, mint, burn]. On a face-up card,
 *   burn above 0 is the wild card's mint fire (to 1, the joker under it) and burn below 0 the cursed
 *   card's scorch, its rim charred with a mint ember, as deep as -burn (to -1). On a face-down card,
 *   burn in (1, 2] is the Raio-X's frosted glass at burn - 1 (from any camera; from above, burn in
 *   (0, 1] is the 21's Carta virada), and burn below 0 the Queima's singe (never from above).
 * - A brass word (stamp): a = [mint 0 to 1, strike 0 to 1 (the mint line's drawn length), aspect, 0],
 *   b = [alpha, danger, ceremony, flat].
 * - A disc, a blind or a token: a = [chip-atlas cell, 1 for a bordeaux lacquer body (0 ivory), 0, 0],
 *   b = [alpha, 0, 0, 0]. A token's cell is `TOKEN_CELL[kind]` (art.ts). */
export interface Instance {
  p: Vec3
  s?: number
  q?: Quat
  a?: Vec4
  b?: Vec4
}

/** The letters of a word in brass, uploaded once (TableRenderer.stampTexture). */
export interface Stamp {
  readonly aspect: number
  dispose(): void
}

export interface Draw {
  mesh: MeshName
  items: Instance[]
  /** Drawn after the opaque pass, refracting what is behind (glass, the loupe's lens). */
  glass?: boolean
  noShadow?: boolean
  /** Casts the shadow of another mesh (a cheaper one). */
  shadowMesh?: MeshName
  depthWrite?: boolean
  noDepth?: boolean
  stamp?: Stamp | null
  /** The stamp's light sweep (0 to 1). */
  stampK?: number
  /** The loupe: the centre it magnifies (0..1 of the view) and by how much. */
  lensC?: Vec2
  lensK?: number
}

/** A billboard particle. kind: 0 dust, 1 spark, 2 ember, 3 glint, 5 smoke (r its density, g the mint
 * light of chaos smoke), 6 felt dust, 7 mint flame, 8 mote, 9 ring. */
export interface Particle {
  x: number
  y: number
  z: number
  size: number
  r: number
  g: number
  bb: number
  a: number
  kind: number
  sx?: number
  sy?: number
  rot?: number
}

export interface Lamp {
  x: number
  y: number
  z: number
  /** Intensity. */
  i: number
  cosOuter: number
  cosInner: number
  color?: Vec3
}

export interface Post {
  haze?: number
  bloom: number
  threshold?: number
  /** Screen ripples: x, y (CSS px), radius, strength. */
  waves?: Vec4[]
  flash?: Vec4
  sat?: number
  expo?: number
  bars?: number
  vig?: number
  /** 0 to 1: how much the vignette leaves the bottom strip alone (the 21's bet tray lies there). */
  vigLow?: number
  /** The ceremony's spotlight in CSS px: x, y, radius, strength. */
  spotPx?: Vec4
  cutZ?: number
}

export interface Frame {
  time: number
  lamp: Lamp
  draws: Draw[]
  particles: Particle[]
  post: Post
  /** Marks on the felt: x, z, radius, kind + strength (1 warm light, 2 mint, 3 dent ring, 4 lifted card's shadow). */
  marks?: Vec4[]
  /** Mint light from under the table (the inverted hand). */
  up?: number
  amb?: number
  /** The room dims around a ceremony. */
  dim?: number
  /** The ceremony's spotlight on the felt: x, z, radius, strength. */
  spotW?: Vec4
  /** A chaos card's mint light: x, y, z, strength. */
  mint?: Vec4
}

/** Where the felt's printed sheet lies on the table, in world units: x, z (its corner), width, depth. */
export type PrintRect = [x: number, z: number, w: number, h: number]

export interface TableShape {
  a: number
  b: number
  exp: number
}
