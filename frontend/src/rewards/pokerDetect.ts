import type { HandRank, LastHand, PokerChaosPlay, PokerView, ShownHand } from '../net/protocol'

/** A win's place on the ladder (DESIGN.md §6, "A escada"): 0 is no win, 6 the rarest hands. */
export type Rung = 0 | 1 | 2 | 3 | 4 | 5 | 6

/** The ribbon a win earns on top of its hand: doubling my stack, or knocking players out. */
export type Banner = { kind: 'doubled' } | { kind: 'knockout'; seats: number[] }

export type PokerRewardEvent =
  | { kind: 'chips' }
  | { kind: 'fold' }
  | { kind: 'all_in'; seat: number }
  | { kind: 'chaos'; id: string }
  | {
      kind: 'hand'
      last: LastHand
      /** Board cards already on the table before the hand ended; the rest is a run-out. */
      dealt: number
      rung: Rung
      delta: number
      /** My stack when the hand started (the plaque counts up from it). */
      before: number
      rank: HandRank | null
      banner: Banner | null
      /** Cards were still to come when the betting ended: an all-in, run out card by card. */
      runOut: boolean
    }

// The rarer the hand, the higher the rung; a win without a showdown is rung 1.
const BY_RANK: Record<HandRank, Rung> = {
  high_card: 2, pair: 2, two_pair: 3, three_of_a_kind: 3, straight: 4, flush: 4,
  full_house: 5, four_of_a_kind: 5, straight_flush: 6, five_of_a_kind: 6,
}

/** Spec F2 §7.2: the rung comes from my hand; doubling my stack or knocking someone out adds one. */
export function rungForHand(last: LastHand, seat: number | null, before: number): { rung: Rung; delta: number; rank: HandRank | null; banner: Banner | null } {
  if (seat === null) return { rung: 0, delta: 0, rank: null, banner: null }
  const delta = last.deltas[seat] ?? 0
  const rank = last.shown.find((s) => s.seat === seat)?.rank ?? null
  if (delta <= 0) return { rung: 0, delta, rank, banner: null }
  const knocked = last.eliminated.filter((out) => last.pots.some((p) => p.winners.includes(seat) && p.eligible.includes(out)))
  const banner: Banner | null = knocked.length > 0 ? { kind: 'knockout', seats: knocked } : delta >= before ? { kind: 'doubled' } : null
  const base = rank === null ? 1 : BY_RANK[rank]
  return { rung: Math.min(6, base + (banner ? 1 : 0)) as Rung, delta, rank, banner }
}

const RANK_ORDER = '23456789TJQKA'

/**
 * The cards of a shown hand that pair up (a trips, two pairs), for the win's animation. The seat's
 * own wild, when its five use it, joins the cards it stands for: the biggest group of the others,
 * the higher rank on a tie (a wild beside an ace and singletons makes the pair of aces). Display
 * only: the server already ranked the hand.
 */
export function matchingCards({ best, wild }: ShownHand): string[] {
  const used = wild !== null && best.includes(wild) ? wild : null
  const count = new Map<string, number>()
  for (const code of best) if (code !== used) count.set(code[0]!, (count.get(code[0]!) ?? 0) + 1)
  const joins = used === null ? null
    : [...count].sort(([a, n], [b, m]) => m - n || RANK_ORDER.indexOf(b) - RANK_ORDER.indexOf(a))[0]?.[0] ?? null
  if (joins !== null) count.set(joins, count.get(joins)! + 1)
  const hits = best.filter((code) => (count.get(code === used ? joins! : code[0]!) ?? 0) >= 2)
  return hits.length >= 2 ? hits : best.slice(0, 3)
}

// A chaos card played this hand: one of each card per seat, so its card and owner name it.
const played = (e: PokerChaosPlay) => `${e.id}:${e.owner}`

/** What changed between two views of the same poker match, as reward events. Pure. */
export function detectPoker(prev: PokerView | null, next: PokerView, seat: number | null): PokerRewardEvent[] {
  if (!prev) return []
  const out: PokerRewardEvent[] = []
  // Every hand finished since the last view, oldest first: two can end in one update (a hand that
  // needs no decision), and each is staged, so every player at the table sees the same hands.
  const seen = prev.last_hand?.hand ?? 0
  const finished = (next.recent_hands.length > 0 ? next.recent_hands : next.last_hand ? [next.last_hand] : []).filter((h) => h.hand > seen)
  const newest = finished.at(-1)
  if (newest) {
    const now = seat === null ? null : next.seats[seat]
    // The next hand is already dealt: its blind sits in `bet`, so chips + bet is my stack after the hand.
    let after = now ? now.chips + (next.hand === newest.hand ? 0 : now.bet) : 0
    const hands: PokerRewardEvent[] = []
    for (const last of [...finished].reverse()) {
      const before = after - (seat === null ? 0 : last.deltas[seat] ?? 0)
      const dealt = prev.hand === last.hand ? prev.board.length : 0
      hands.unshift({ kind: 'hand', last, dealt, before, runOut: dealt < last.board.length, ...rungForHand(last, seat, before) })
      after = before
    }
    out.push(...hands)
  }
  if (next.hand === prev.hand) {
    const was = new Map(prev.seats.map((s) => [s.seat, s]))
    const changed = next.seats.map((s) => [was.get(s.seat), s] as const).filter(([before]) => before)
    const shoved = changed.filter(([before, now]) => now.all_in && !before!.all_in).map(([, now]) => now.seat)
    if (shoved.length > 0) out.push({ kind: 'all_in', seat: shoved.includes(seat ?? -1) ? seat! : shoved[0]! })
    else if (changed.some(([before, now]) => now.bet > before!.bet)) out.push({ kind: 'chips' })
    if (changed.some(([before, now]) => now.folded && !before!.folded)) out.push({ kind: 'fold' })
  }
  // A card played since the last view sounds once; a new hand starts with none played.
  const known = new Set(next.hand === prev.hand ? prev.events.active.map(played) : [])
  for (const e of next.events.active) if (!known.has(played(e))) out.push({ kind: 'chaos', id: e.id })
  return out
}
