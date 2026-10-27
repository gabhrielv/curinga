/**
 * The oval table (DESIGN.md, F2 mockup A): the viewer sits at the bottom and the others follow
 * clockwise along the rim, as play moves (seat + 1 sits on the viewer's left).
 */

/** Seats in display order: the viewer's seat first (seat 0 for spectators), then clockwise. */
export function clockwise(count: number, me: number | null): number[] {
  const start = me ?? 0
  return Array.from({ length: count }, (_, i) => (start + i) % count)
}

export interface Spot {
  /** Percent of the table box, the center of the element. */
  left: number
  top: number
}

const RIM_X = 0.47 // a little inside the oval's half-width, so plates never leave the box
const RIM_Y = 0.5

/** Where the k-th seat in display order sits on the rim (k = 0 is the bottom). */
export function rimSpot(k: number, count: number): Spot {
  const angle = Math.PI / 2 + (2 * Math.PI * k) / count
  return { left: 50 + 100 * RIM_X * Math.cos(angle), top: 50 + 100 * RIM_Y * Math.sin(angle) }
}

/** The felt in front of a seat, where its bet chips and markers lie. */
export function feltSpot(spot: Spot, pull = 0.42): Spot {
  return { left: spot.left + (50 - spot.left) * pull, top: spot.top + (50 - spot.top) * pull }
}

/** Percent of a stat count over the hands dealt, or null before the first hand. */
export function rate(count: number, hands: number): number | null {
  return hands > 0 ? Math.round((100 * count) / hands) : null
}

/**
 * Where the i-th of n hole cards leans in a fanned hand: -1 to the left, 1 to the right, 0 straight
 * (the middle one of three, with Três cartas).
 */
export function fanSide(i: number, n: number): -1 | 0 | 1 {
  const middle = (n - 1) / 2
  return i < middle ? -1 : i > middle ? 1 : 0
}
