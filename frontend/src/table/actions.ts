import type { PokerView } from '../net/protocol'

/** What a seat did, as the table tells it (spec §4): an opening bet is a bet, a bet on top of one a raise. */
export interface TableAction {
  seat: number
  kind: 'small_blind' | 'big_blind' | 'check' | 'call' | 'bet' | 'raise' | 'all_in' | 'fold'
  /** The seat's total bet on the street after the action. */
  amount: number
  /** What it put in with this action. */
  added: number
  /** A bet or raise at least as large as the pot in the middle (spec §4.1). */
  heavy: boolean
  /** The server played it because the seat's clock ran out. */
  timedOut: boolean
}

/** A new hand's blinds, as the table tells them while it deals. */
export function blindActions(view: PokerView): TableAction[] {
  return view.history
    .filter((line) => line.kind === 'small_blind' || line.kind === 'big_blind')
    .map((line) => ({ seat: line.seat, kind: line.kind as TableAction['kind'], amount: line.amount, added: line.amount, heavy: false, timedOut: false }))
}

/** The public actions since the last view of the same hand, in order. */
export function newActions(prev: PokerView | null, next: PokerView): TableAction[] {
  if (!prev || prev.hand !== next.hand || next.history.length <= prev.history.length) return []
  // The pot in the middle before these actions: the bets on the street are not in it yet.
  const middle = prev.pot - prev.seats.reduce((sum, s) => sum + s.bet, 0)
  return next.history.slice(prev.history.length).map((line, j) => {
    const index = prev.history.length + j
    const before = next.history.slice(0, index).filter((h) => h.street === line.street)
    const mine = [...before].reverse().find((h) => h.seat === line.seat)?.amount ?? 0
    const top = Math.max(0, ...before.map((h) => h.amount))
    const added = line.kind === 'fold' || line.kind === 'check' ? 0 : Math.max(0, line.amount - mine)
    const kind = (line.kind === 'raise' && top === 0 ? 'bet' : line.kind) as TableAction['kind']
    const forcing = kind === 'bet' || kind === 'raise' || kind === 'all_in'
    return { seat: line.seat, kind, amount: line.amount, added, heavy: forcing && middle > 0 && added >= middle, timedOut: line.timed_out }
  })
}
