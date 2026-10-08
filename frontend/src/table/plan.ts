import type { TableAction } from './actions'
import type { Change } from './snapshot'

/*
 * The table's choreography (spec §4): from what changed on the table and what the seats did, the
 * steps to play and when (ms from now). Pure, so the timing rules are tested without a DOM.
 */

export type Step =
  /** What a seat did, in a pill over it (spec §4.2). */
  | { at: number; fx: 'tag'; act: TableAction }

export interface PlanContext {
  /** My seat, or null for a spectator. */
  me: number | null
}

export function plan(_changes: Change[], acts: TableAction[], _ctx: PlanContext): Step[] {
  const steps: Step[] = []
  // The all-in has its own stamp (PokerRewardLayer); every other action gets its pill.
  acts.filter((a) => a.kind !== 'all_in').forEach((act, i) => steps.push({ at: i * 60, fx: 'tag', act }))
  return steps.sort((a, b) => a.at - b.at)
}
