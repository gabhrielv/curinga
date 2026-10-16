/*
 * The chips a value shows on the felt (DESIGN.md "Chips"): they always add up to the value, grow in
 * number with it until a pile is full, and follow a pyramid, a few of the top chip the value can hold
 * and more of each chip below it. Past full, the same number of chips colors up into bigger ones.
 * Then they stand in towers of one color, with a few lying loose at the edge.
 */

export const DENOMINATIONS = [500, 100, 25, 5, 1] as const
export type Denomination = (typeof DENOMINATIONS)[number]
export type Counts = Record<Denomination, number>

/** The pot's pile is full with 120 chips, at 4.000: every chip of a table of four with 1.000 each. */
export const MAX_CHIPS = 120
export const FULL_PILE = 4000
/** The share of the count each chip gets, from the top chip a value can hold down to the 5. */
const PYRAMID = [1, 2.6, 5.2, 8]
/** A chip once the value is worth 1.6 of it: a 30 pot has no 25, a 40 one has. */
const HOLDS = 1.6

type Scale = { max?: number; full?: number }

/** How many chips a value shows: a curve that rises fast for small pots and is full at `full`. */
export function chipTarget(value: number, { max = MAX_CHIPS, full = FULL_PILE }: Scale = {}): number {
  if (value <= 0) return 0
  return Math.max(1, Math.min(max, Math.round(max * Math.pow(Math.min(value, full) / full, 0.75))))
}

const total = (c: Counts) => c[500] + c[100] + c[25] + c[5] + c[1]

/** The chips that show `value`: exact, near its target count, a pyramid of the chips it can hold. */
export function compose(value: number, scale: Scale = {}): Counts {
  const counts: Counts = { 500: 0, 100: 0, 25: 0, 5: 0, 1: Math.max(0, value) % 5 }
  const v = Math.max(0, value) - counts[1]
  if (v === 0) return counts
  const n = Math.max(1, chipTarget(value, scale) - counts[1])
  const usable = ([500, 100, 25, 5] as const).filter((d) => d === 5 || d <= v / HOLDS)
  const weights = PYRAMID.slice(PYRAMID.length - usable.length)
  // From the top chip down: as many as leave the rest, spread as the pyramid of the chips below it,
  // landing on the target count (the rest's mean chip worth decides).
  let rest = v, left = n
  usable.forEach((d, i) => {
    if (d === 5) return
    const below = usable.slice(i + 1), w = weights.slice(i + 1)
    const mean = below.reduce((s, b, j) => s + b * w[j]!, 0) / w.reduce((a, b) => a + b, 0)
    const k = Math.round((rest - mean * left) / (d - mean))
    counts[d] = Math.max(0, Math.min(k, Math.floor(rest / d)))
    rest -= counts[d] * d
    left -= counts[d]
  })
  counts[5] = rest / 5
  const holds = (d: Denomination) => usable.includes(d as 500 | 100 | 25 | 5)
  // Too many chips (the 5s took what the big ones could not): color up from the bottom.
  for (const [low, k, high] of [[5, 5, 25], [25, 4, 100], [100, 5, 500]] as const) {
    while (total(counts) - n > 2 && counts[low] >= k && holds(high)) { counts[low] -= k; counts[high] += 1 }
  }
  // Too few: break the biggest chip into change.
  for (;;) {
    if (n - total(counts) <= 2) break
    const top = ([500, 100, 25] as const).find((d) => counts[d] > 0)
    if (top === undefined) break
    const [low, k] = top === 500 ? [100, 5] as const : top === 100 ? [25, 4] as const : [5, 5] as const
    counts[top] -= 1
    counts[low] += k
  }
  return counts
}

export interface Tower { value: Denomination; height: number }

/**
 * Towers of one color: each color stands 12, 9, 6 and 3 high (and again), so a pile has big, medium
 * and small towers, the tallest first; runs of one or two lie loose, and a pile sheds a few more
 * chips the bigger it is (one for every 16, 8 at most), so it never looks stacked by a machine.
 */
export function towers(counts: Counts, { heights = [12, 9, 6, 3], shed = true }: { heights?: number[]; shed?: boolean } = {}): { stand: Tower[]; loose: Denomination[] } {
  const all: Tower[] = []
  for (const value of DENOMINATIONS) {
    let left = counts[value]
    for (let k = 0; left > 0; k++) {
      const height = Math.min(heights[k % heights.length]!, left)
      all.push({ value, height })
      left -= height
    }
  }
  const loose: Denomination[] = []
  for (const t of all) if (t.height <= 2) { for (let i = 0; i < t.height; i++) loose.push(t.value); t.height = 0 }
  const stand = all.filter((t) => t.height > 0).sort((a, b) => b.height - a.height || b.value - a.value)
  if (shed) {
    let more = Math.min(8, Math.floor(total(counts) / 16)) - loose.length
    for (const t of stand) {
      if (more <= 0) break
      if (t.height > 4) { t.height -= 1; loose.push(t.value); more -= 1 }
    }
    stand.sort((a, b) => b.height - a.height || b.value - a.value)
  }
  return { stand, loose }
}

/** A chip on the felt: where its tower stands (x, y, px from the anchor), how high it sits, its turn. */
export interface PlacedChip { value: Denomination; x: number; y: number; lift: number; rotation: number }

export const CHIP_STEP = 2.5
// Three rows that fit between the board and my cards (56 px above the foot, 56 below, 230 wide at 26 px
// a chip): the tallest towers at the back, the short ones in front and to the sides.
const SLOTS: [number, number][] = [[0, -12], [-30, -12], [30, -12], [-60, -12], [60, -12], [-90, -10], [90, -10],
  [-15, 4], [15, 4], [-45, 4], [45, 4], [-75, 6], [75, 6],
  [0, 20], [-30, 20], [30, 20], [-60, 20], [60, 20]]
// Loose chips along the pile's front edge, spread over its width from the middle out (fractions of it).
const LOOSE = [0.42, 0.62, 0.22, 0.82, 0.5, 0.04, 0.96, 0.3, 0.7]
const nudge = (i: number, k: number) => ((i * 7919 + k * 104729) % 5) - 2
const turn = (i: number, k: number) => (k * 47 + i * 31) % 360

/** The pot's pile at the felt's scale, in drawing order: back to front, each tower bottom to top. */
export function pileLayout(value: number): PlacedChip[] {
  const { stand, loose } = towers(compose(value))
  const items: { y: number; chips: PlacedChip[] }[] = []
  stand.forEach((t, i) => {
    const [sx, sy] = SLOTS[i % SLOTS.length]!
    const x = sx + nudge(i, 1), y = sy + nudge(i, 2)
    items.push({ y, chips: Array.from({ length: t.height }, (_, k) => ({ value: t.value, x, y, lift: k * CHIP_STEP, rotation: turn(i, k) })) })
  })
  const bases = items.flatMap((it) => it.chips.slice(0, 1))
  const left = Math.min(0, ...bases.map((c) => c.x)) - 18, right = Math.max(0, ...bases.map((c) => c.x)) + 18
  const front = bases.length > 0 ? Math.max(...bases.map((c) => c.y)) : -6
  loose.forEach((value, i) => {
    const x = Math.round(left + (right - left) * LOOSE[i % LOOSE.length]!)
    const y = front + 12 + (i % 3) * 4
    items.push({ y, chips: [{ value, x, y, lift: 0, rotation: (i * 83) % 360 }] })
  })
  return items.sort((a, b) => a.y - b.y).flatMap((it) => it.chips)
}

/** A bet in front of a seat: towers of up to 20 in a row from its anchor rightwards, loose chips last. */
export function betLayout(value: number, gap = 30): PlacedChip[] {
  const { stand, loose } = towers(compose(value, { max: 30, full: 1000 }), { heights: [20], shed: false })
  const chips = stand.flatMap((t, i) => Array.from({ length: t.height }, (_, k) => ({ value: t.value, x: i * gap, y: 0, lift: k * CHIP_STEP, rotation: turn(i, k) })))
  loose.forEach((value, i) => chips.push({ value, x: stand.length * gap + i * 8, y: 4 + i * 3, lift: 0, rotation: (i * 70) % 360 }))
  return chips
}
