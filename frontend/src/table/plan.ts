import type { TableAction } from './actions'
import type { CardSnap, Change } from './snapshot'

/*
 * The table's choreography (spec §4): from what changed on the table and what the seats did, the
 * steps to play and when (ms from now). Pure, so the timing rules are tested without a DOM.
 */

/** How a bet lands: a call plainly, a bet or raise higher with a slam, a pot-sized one with the camera too. */
export type Power = 'call' | 'raise' | 'heavy'

export type Step =
  /** What a seat did, in a pill over it (spec §4.2). */
  | { at: number; fx: 'tag'; act: TableAction }
  /** Chips `from`..`to` of a bet's stack fly in from the seat (or my balance). */
  | { at: number; fx: 'chips'; key: string; from: number; to: number; seat: number; power: Power; amount: number }
  /** Two knocks on the felt: a check. */
  | { at: number; fx: 'knock'; seat: number }
  /** A card the table no longer shows, thrown to the middle (a fold, a muck). */
  | { at: number; fx: 'throw'; key: string; card: CardSnap; seat: number; order: number; mine: boolean }

export interface PlanContext {
  /** My seat, or null for a spectator. */
  me: number | null
}

/** `12:seat-3-1` → 3; `12:me-0` → my seat; anything else → null. */
export function seatOfKey(key: string, me: number | null): number | null {
  const spot = key.split(':')[1] ?? ''
  if (spot.startsWith('me-')) return me
  const m = /^seat-(\d+)-/.exec(spot)
  return m ? Number(m[1]) : null
}

export function plan(changes: Change[], acts: TableAction[], ctx: PlanContext): Step[] {
  const steps: Step[] = []
  const actOf = (seat: number) => [...acts].reverse().find((a) => a.seat === seat)
  // The all-in has its own stamp (PokerRewardLayer); every other action gets its pill.
  acts.filter((a) => a.kind !== 'all_in').forEach((act, i) => steps.push({ at: i * 60, fx: 'tag', act }))
  for (const act of acts) if (act.kind === 'check') steps.push({ at: 0, fx: 'knock', seat: act.seat })

  for (const change of changes) {
    if (change.kind !== 'chips') continue
    const seat = Number(change.key)
    const act = actOf(seat)
    // My all-in already slides my stack to the felt (PokerRewardLayer): its chips are not flown twice.
    if (act?.kind === 'all_in' && seat === ctx.me) continue
    const power: Power = act?.heavy ? 'heavy' : act && ['bet', 'raise', 'all_in'].includes(act.kind) ? 'raise' : 'call'
    steps.push({ at: 0, fx: 'chips', key: change.key, from: change.from, to: change.to, seat, power, amount: change.amount })
  }

  const thrown = new Map<number, number>()
  for (const change of changes) {
    if (change.kind !== 'gone') continue
    const seat = seatOfKey(change.key, ctx.me)
    if (seat === null) continue
    const order = thrown.get(seat) ?? 0
    thrown.set(seat, order + 1)
    steps.push({ at: order * 60, fx: 'throw', key: change.key, card: change.card, seat, order, mine: change.key.includes(':me-') })
  }
  return steps.sort((a, b) => a.at - b.at)
}
