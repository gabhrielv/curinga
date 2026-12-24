/** Each card's own staging, for those that have one. Everything a card leaves out it gets from
 * `common.ts`, so a new card shows with no line here (wave 1 spec §12.8). */

import { COMMON, type Staging } from './common'
import { baseOf } from './deck'

const STAGINGS: Record<string, Partial<Staging>> = {
  'chess.lava': { ground: 3 },
  'chess.ice': { ground: 4 },
  // the two colours of the table's clock: a Pressa is time
  'chess.haste': { colors: { dark: [0.215, 0.026, 0.050], light: [0.93, 0.47, 0.17] } },
}

export const stagingFor = (id: string): Staging => ({ ...COMMON, ...STAGINGS[baseOf(id)] })
