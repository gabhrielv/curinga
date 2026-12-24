/** How a card shows on the table while it is played, and what every card gets without a line of its own:
 * its squares and the pieces it marks keep a mint light, and the other side's card stands before me. */

import type { Ground, Prop } from '../scene/state'

/** A colour as the board's shader takes it: linear red, green and blue. */
export type Rgb = readonly [number, number, number]

export interface Staging {
  /** A legendary card's board while it acts: its dark squares and its light ones. */
  colors: { dark: Rgb; light: Rgb } | null
  /** How the squares chosen for it are drawn, before and while it is announced: the ground it will
   * open, or a mint light. */
  ground: Ground | 'light'
  /** What stands on its squares while it acts, and the ground under it. */
  stands: { type: Prop['type']; floor: Ground } | null
  /** The ranks its crowns are let into, white's and black's. */
  crowns: ((upgraded: boolean) => [number, number]) | null
  /** Plates close round the pieces it marks. */
  wears: boolean
}

export const COMMON: Staging = { colors: null, ground: 'light', stands: null, crowns: null, wears: false }

/** How long the other side's card stands before the table goes on, in seconds. */
export const STAGE_SECONDS = 1.9
