import type { BlackjackView, LastRound, SeatOutcomeView } from '../net/protocol'

export type Tier = 0 | 1 | 2 | 3

export type RewardEvent =
  | { kind: 'bet' }
  | { kind: 'deal' }
  | { kind: 'bust' }
  | { kind: 'chaos'; id: string }
  | { kind: 'card_won'; id: string }
  | { kind: 'round'; last: LastRound; mine: SeatOutcomeView | null; tier: Tier; blackjack: boolean; before: number }

/** Spec §5.3: the seat's delta over its initial bet, so a doubled win or two split wins reach 2. */
export function tierFor(mine: SeatOutcomeView | null): { tier: Tier; blackjack: boolean } {
  if (!mine || mine.delta <= 0) return { tier: 0, blackjack: false }
  const blackjack = mine.hands.some((h) => h.outcome === 'blackjack')
  const ratio = mine.bet ? mine.delta / mine.bet : 0
  return { tier: ratio >= 2 ? 3 : blackjack || ratio >= 1.5 ? 2 : 1, blackjack }
}

const cardsOnTable = (v: BlackjackView) =>
  v.dealer.cards.length + v.dealer.hidden + v.seats.reduce((n, s) => n + s.hands.reduce((m, h) => m + h.cards.length, 0), 0)

/** What changed between two views of the same match, as reward events (spec §5.1). Pure. */
export function detect(prev: BlackjackView | null, next: BlackjackView, seat: number | null): RewardEvent[] {
  if (!prev) return []
  const out: RewardEvent[] = []
  const mine = seat === null ? null : next.seats[seat] ?? null
  const before = seat === null ? null : prev.seats[seat] ?? null
  if (next.last_round && next.last_round.round !== prev.last_round?.round) {
    const outcome = seat === null ? null : next.last_round.seats.find((s) => s.seat === seat) ?? null
    out.push({ kind: 'round', last: next.last_round, mine: outcome, ...tierFor(outcome), before: before?.chips ?? 0 })
  }
  if (next.round === prev.round) {
    if (mine && before && before.bet === null && mine.bet !== null) out.push({ kind: 'bet' })
    if (cardsOnTable(next) > cardsOnTable(prev)) out.push({ kind: 'deal' })
    if (mine && before && mine.hands.some((h, i) => h.busted && !before.hands[i]?.busted)) out.push({ kind: 'bust' })
  }
  // a collective card played: a rule of the table's enters
  const known = new Set(prev.events.active.map((e) => `${e.id}:${e.owner}`))
  for (const e of next.events.active) if (!known.has(`${e.id}:${e.owner}`)) out.push({ kind: 'chaos', id: e.id })
  const had = prev.you?.chaos_hand.length ?? 0
  const has = next.you?.chaos_hand ?? []
  if (has.length > had && (next.phase === 'discarding' || next.phase === 'over')) out.push({ kind: 'card_won', id: has[has.length - 1]! })
  return out
}
