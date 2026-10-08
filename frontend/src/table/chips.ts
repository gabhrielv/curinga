/**
 * How many clay chips a bet or the pot shows on the desktop table (spec §3): a stack grows with
 * the bet in big blinds, so a raise visibly towers over a call at every blind level.
 */
export function chipsFor(amount: number, big: number): number {
  if (amount <= 0) return 0
  if (big <= 0) return 1
  return Math.max(1, Math.min(14, Math.round(2 + 2.2 * Math.log(Math.max(amount / big, 0.5) * 2))))
}

export function potChips(amount: number, big: number): number {
  return Math.round(chipsFor(amount, big) * 2.6) // 36 at most
}

/** A chip of a bet's stack, seen from the side: columns of seven, 4 px apart, 30 px between columns. */
export function stackSpot(i: number): { left: number; bottom: number } {
  return { left: Math.floor(i / 7) * 30 - 14, bottom: (i % 7) * 4 }
}

const PILE_ORDER = [2, 1, 3, 0, 4]

/** A chip of the pot's pile: five columns filled from the middle out, 4 px a row. */
export function pileSpot(i: number): { left: number; bottom: number; column: number } {
  const column = PILE_ORDER[i % 5]!
  return { left: (column - 2) * 30 - 14, bottom: Math.floor(i / 5) * 4, column }
}

/** Clay colors in bands of three, as real stacks are sorted by value. */
export const CHIP_BANDS = ['#f3ebd9', '#6b1020', '#14583c']
