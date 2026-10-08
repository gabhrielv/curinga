import type { TableAction } from './actions'
import type { Rect } from './fx'
import type { BetSnap, CardSnap, Change } from './snapshot'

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
  /** Chips fly from a seat into a stack the table already gathered (the call that closed the street). */
  | { at: number; fx: 'feed'; seat: number; bet: BetSnap; power: Power }
  /** Two knocks on the felt: a check. */
  | { at: number; fx: 'knock'; seat: number }
  /** A card the table no longer shows, thrown to the middle (a fold, a muck). */
  | { at: number; fx: 'throw'; key: string; card: CardSnap; seat: number; order: number; mine: boolean }
  /** The old hand's cards back to the deck. */
  | { at: number; fx: 'collect'; card: CardSnap; order: number }
  | { at: number; fx: 'dealer'; from: Rect }
  | { at: number; fx: 'shuffle' }
  /** A card from the deck to its place; `down` cards (mine) arrive face down and turn later. */
  | { at: number; fx: 'deal'; key: string; down: boolean }
  | { at: number; fx: 'flip'; key: string; up: boolean; lift: boolean }
  /** The same card to its new place (my live hand, from the bar to the felt). */
  | { at: number; fx: 'move'; key: string; from: Rect }
  /** A bet swirls into the pot. */
  | { at: number; fx: 'gather'; bet: BetSnap; order: number }
  /** The pile shows chips `from`..`to`, dropping in, and the pot's amount counts up by `counted`. */
  | { at: number; fx: 'pile'; from: number; to: number; counted: number }
  /** A burn, then three cards together, fanned out and turned one by one. */
  | { at: number; fx: 'flop'; keys: string[] }
  /** A burn, then the turn or the river; the live river waits, peeks and turns with a flash. */
  | { at: number; fx: 'street'; key: string; suspense: boolean }

export interface PlanContext {
  /** My seat, or null for a spectator. */
  me: number | null
  /** The small blind's seat: the deal starts there. */
  sb?: number | null
  seats?: number
  /** The table draws a finished hand: its river has its own suspense (the run-out). */
  staging?: boolean
}

const NEW_HAND = { shuffle: 350, blinds: 1050, deal: 1100, card: 92, flight: 360, turnAfter: 420, turnEach: 150 }
const GATHER = { early: 150, afterChips: 650, each: 70, flight: 620, board: 200 }

/** `12:seat-3-1` → 3; `12:me-0` → my seat; anything else → null. */
export function seatOfKey(key: string, me: number | null): number | null {
  const spot = key.split(':')[1] ?? ''
  if (spot.startsWith('me-')) return me
  const m = /^seat-(\d+)-/.exec(spot)
  return m ? Number(m[1]) : null
}

const isBoard = (key: string) => key.includes(':board-')
const isMine = (key: string) => key.includes(':me-')
const cardIndex = (key: string) => Number(key.slice(key.lastIndexOf('-') + 1))

export function plan(changes: Change[], acts: TableAction[], ctx: PlanContext): Step[] {
  const steps: Step[] = []
  const actOf = (seat: number) => [...acts].reverse().find((a) => a.seat === seat)
  const powerOf = (act: TableAction | undefined): Power =>
    act?.heavy ? 'heavy' : act && ['bet', 'raise', 'all_in'].includes(act.kind) ? 'raise' : 'call'
  const of = <K extends Change['kind']>(kind: K) => changes.filter((c): c is Extract<Change, { kind: K }> => c.kind === kind)

  // The all-in has its own stamp (PokerRewardLayer); every other action gets its pill.
  acts.filter((a) => a.kind !== 'all_in').forEach((act, i) =>
    steps.push({ at: (act.kind === 'small_blind' || act.kind === 'big_blind') ? NEW_HAND.blinds + i * 150 : i * 60, fx: 'tag', act }))
  for (const act of acts) if (act.kind === 'check') steps.push({ at: 0, fx: 'knock', seat: act.seat })

  if (changes.some((c) => c.kind === 'hand')) {
    of('gone').forEach((c, order) => steps.push({ at: 0, fx: 'collect', card: c.card, order }))
    for (const c of of('dealer')) steps.push({ at: 0, fx: 'dealer', from: c.from })
    steps.push({ at: NEW_HAND.shuffle, fx: 'shuffle' })
    of('chips').forEach((c, i) => steps.push({ at: NEW_HAND.blinds + i * 150, fx: 'chips', key: c.key, from: c.from, to: c.to, seat: Number(c.key), power: 'call', amount: c.amount }))
    const seats = ctx.seats ?? 1
    const sb = ctx.sb ?? 0
    const order = (key: string) => cardIndex(key) * seats + (((seatOfKey(key, ctx.me) ?? 0) - sb + seats) % seats)
    const dealt = of('dealt').filter((c) => !isBoard(c.key)).sort((a, b) => order(a.key) - order(b.key))
    dealt.forEach((c, j) => steps.push({ at: NEW_HAND.deal + j * NEW_HAND.card, fx: 'deal', key: c.key, down: isMine(c.key) }))
    dealt.filter((c) => isMine(c.key)).forEach((c, i) =>
      steps.push({ at: NEW_HAND.deal + dealt.length * NEW_HAND.card + NEW_HAND.turnAfter + i * NEW_HAND.turnEach, fx: 'flip', key: c.key, up: true, lift: true }))
    for (const c of of('moved')) steps.push({ at: NEW_HAND.deal, fx: 'move', key: c.key, from: c.from })
    return steps.sort((a, b) => a.at - b.at)
  }

  for (const c of of('chips')) {
    const seat = Number(c.key)
    const act = actOf(seat)
    // My all-in already slides my stack to the felt (PokerRewardLayer): its chips are not flown twice.
    if (act?.kind === 'all_in' && seat === ctx.me) continue
    steps.push({ at: 0, fx: 'chips', key: c.key, from: c.from, to: c.to, seat, power: powerOf(act), amount: c.amount })
  }

  const thrown = new Map<number, number>()
  const dealtKeys = new Set(of('dealt').map((c) => c.key))
  const slid = new Set<string>()
  for (const c of of('gone')) {
    // A staged hand takes my live cards from the bar (the phone) to my plate: they slide there, never thrown as a fold.
    if (ctx.staging && isMine(c.key)) {
      const plate = `${c.key.split(':')[0]}:seat-${ctx.me}-${cardIndex(c.key)}`
      if (dealtKeys.has(plate)) {
        steps.push({ at: 0, fx: 'move', key: plate, from: c.card.rect })
        slid.add(plate)
      }
      continue
    }
    const seat = seatOfKey(c.key, ctx.me)
    if (seat === null) continue
    const order = thrown.get(seat) ?? 0
    thrown.set(seat, order + 1)
    steps.push({ at: order * 60, fx: 'throw', key: c.key, card: c.card, seat, order, mine: isMine(c.key) })
  }

  // The street ends: the call that closed it lands first, then every bet swirls into the pot.
  const gathered = of('gathered')
  let feeds = 0
  for (const c of gathered) {
    const act = actOf(Number(c.key))
    if (act && act.added > 0 && act.kind !== 'fold' && !(act.kind === 'all_in' && Number(c.key) === ctx.me)) {
      steps.push({ at: 0, fx: 'feed', seat: Number(c.key), bet: c.bet, power: powerOf(act) })
      feeds += 1
    }
  }
  const start = feeds > 0 || of('chips').length > 0 ? GATHER.afterChips : GATHER.early
  gathered.forEach((c, order) => steps.push({ at: start + order * GATHER.each, fx: 'gather', bet: c.bet, order }))
  const gatheredBy = gathered.length > 0 ? start + (gathered.length - 1) * GATHER.each + GATHER.flight : 0
  const counted = gathered.reduce((sum, c) => sum + c.bet.amount, 0)
  for (const c of of('pile')) if (c.to > c.from) steps.push({ at: gatheredBy, fx: 'pile', from: c.from, to: c.to, counted })

  const board = of('dealt').filter((c) => isBoard(c.key)).map((c) => c.key).sort((a, b) => cardIndex(a) - cardIndex(b))
  const boardAt = gatheredBy > 0 ? gatheredBy + GATHER.board : 0
  if (board.length === 3) steps.push({ at: boardAt, fx: 'flop', keys: board })
  else board.forEach((key, j) => steps.push({ at: boardAt + j * 900, fx: 'street', key, suspense: cardIndex(key) === 4 && !ctx.staging }))
  for (const c of of('dealt')) if (!isBoard(c.key) && !slid.has(c.key)) steps.push({ at: 0, fx: 'deal', key: c.key, down: false })
  for (const c of of('turned')) steps.push({ at: 0, fx: 'flip', key: c.key, up: c.up, lift: !isBoard(c.key) })
  for (const c of of('moved')) steps.push({ at: 0, fx: 'move', key: c.key, from: c.from })
  return steps.sort((a, b) => a.at - b.at)
}
