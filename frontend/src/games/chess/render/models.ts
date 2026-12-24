/** Each model's height in board units (the head of a piece reaches this high). */

import type { BakeType } from './bake'

export const HEIGHT: Record<BakeType, number> = {
  pawn: 0.92, rook: 1.12, knight: 1.25, bishop: 1.30, queen: 1.50, king: 1.72, chancellor: 1.33, archbishop: 1.50, amazon: 1.70,
  wall: 0.70, armorF: 0.60, armorB: 0.60, clock: 1.56, button: 0.3, book: 0.2,
}
