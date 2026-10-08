/**
 * The desktop table (spec §3, layout A) in pixels of a 1200 x 680 box, the size of the approved
 * mockup's table; components place things in percents of the real box (`pct`). The felt is an
 * ellipse; seat k = 0 is me, at the bottom, and the others follow clockwise, as play moves.
 */
export interface Pt { x: number; y: number }
export interface Pct { left: number; top: number }

export const BOX = { w: 1200, h: 680 }
/** The felt, without its lacquer rail. */
export const FELT = { x: 50, y: 70, w: 1100, h: 560 }
const CX = FELT.x + FELT.w / 2
const CY = FELT.y + FELT.h / 2
const RX = FELT.w / 2
const RY = FELT.h / 2

export const DESK = {
  board: { x: 600, y: 344 },
  /** The pot pile's foot, under the board. */
  pot: { x: 600, y: 440 },
  deck: { x: 338, y: 344 },
  myCards: { x: 600, y: 580 },
  myBet: { x: 600, y: 514 },
  /** The right edge of my hand's name, left of my cards. */
  myName: { x: 516, y: 584 },
  myChaos: { x: 764, y: 584 },
  myButton: { x: 692, y: 632 },
} as const

export const pct = (p: Pt): Pct => ({ left: (p.x / BOX.w) * 100, top: (p.y / BOX.h) * 100 })

const angle = (k: number, n: number) => Math.PI / 2 + (2 * Math.PI * k) / n

/** The center of seat k's plate, on the rim of the felt. */
export function seatPoint(k: number, n: number): Pt {
  const a = angle(k, n)
  return { x: Math.round((CX + RX * Math.cos(a)) * 100) / 100, y: Math.round((CY + RY * Math.sin(a)) * 100) / 100 }
}

/** Where seat k's bet lies: 64% of the way out from the center; mine just above my cards. */
export function betPoint(k: number, n: number): Pt {
  if (k === 0) return DESK.myBet
  const a = angle(k, n)
  return { x: CX + RX * 0.64 * Math.cos(a), y: CY + RY * 0.64 * Math.sin(a) }
}

/** The dealer disc: 62 px from the plate toward the center, 74 px to the side, clear of the bet. */
export function buttonPoint(k: number, n: number): Pt {
  if (k === 0) return DESK.myButton
  const s = seatPoint(k, n)
  const dx = CX - s.x, dy = CY - s.y, len = Math.hypot(dx, dy)
  return { x: s.x + (dx / len) * 62 + (-dy / len) * 74, y: s.y + (dy / len) * 62 + (dx / len) * 74 }
}

/** The light on the felt in front of whoever is to act. */
export function spotlightPoint(k: number, n: number): Pt {
  if (k === 0) return { x: 600, y: 530 }
  const s = seatPoint(k, n)
  return { x: s.x + (CX - s.x) * 0.3, y: s.y + (CY - s.y) * 0.3 }
}

export function insideFelt(p: Pt): boolean {
  return ((p.x - CX) / RX) ** 2 + ((p.y - CY) / RY) ** 2 <= 1
}
