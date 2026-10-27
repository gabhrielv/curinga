/** What the table draws, read from a server view once: each seat by its drawn place, the board, the
 * pot on the felt, the discs, the chaos cards, whose decision it is. The scene never decides a rule:
 * everything here is the view's. */

import type { PokerView } from '../../../net/protocol'
import { placeOf, seatOrder } from './layout'

export interface SeatModel {
  seat: number
  place: number
  name: string
  chips: number
  bet: number
  /** Its hole cards as I may see them: a face, or null for a back. Empty when out of the hand. */
  cards: (string | null)[]
  /** Shown at a showdown (turned up, side by side). */
  shown: boolean
  folded: boolean
  eliminated: boolean
  /** The board card that is this seat's wild. */
  wild: string | null
  /** Chaos cards it holds (the count; mine are drawn as cards). */
  chaos: number
}

export interface TableModel {
  n: number
  /** My seat, or null for a spectator. */
  me: number | null
  /** By drawn place. */
  seats: SeatModel[]
  board: string[]
  inverted: boolean
  /** The chips already in the middle (the view's pot without this street's bets). */
  pot: number
  button: number | null
  sb: number | null
  bb: number | null
  /** The chaos cards played this hand, in order. */
  active: string[]
  /** My chaos hand. */
  myChaos: string[]
  /** The place whose decision the table waits on. */
  deciding: number | null
  /** The card I spied: whose, which of its cards, and its face. */
  spied: { seat: number; index: number; card: string } | null
  /** The seats someone spied this hand (their cards lie apart, under the loupe). */
  spiedSeats: number[]
  hand: number
}

export function modelOf(view: PokerView, names: string[]): TableModel {
  const n = view.seats.length
  const me = view.you?.seat ?? null
  const order = seatOrder(view)
  const spied = view.you?.spied ?? null
  const seats = order.map((seat, place): SeatModel => {
    const s = view.seats[seat]!
    const mine = me !== null && seat === me
    let cards: (string | null)[] = []
    if (s.in_hand) {
      cards = mine ? [...(view.you?.hole ?? [])] : Array.from({ length: s.cards }, () => null)
      if (!mine && spied && spied.seat === seat && spied.index < cards.length) cards[spied.index] = spied.card
    }
    return {
      seat, place, name: names[seat] ?? `#${seat + 1}`, chips: s.chips, bet: s.bet, cards, shown: false,
      folded: s.folded, eliminated: s.eliminated, wild: s.wild,
      chaos: s.eliminated ? 0 : mine ? (view.you?.chaos_hand.length ?? 0) : s.chaos_hand_size,
    }
  })
  const chooser = view.seats.find((s) => s.choosing)?.seat ?? null
  const deciding = view.to_act ?? chooser
  const bets = view.seats.reduce((t, s) => t + s.bet, 0)
  return {
    n, me, seats, board: [...view.board], inverted: view.inverted, pot: Math.max(0, view.pot - bets),
    // the blinds' discs leave with the first street's bets; once the match is over the button goes too (spec §7.8)
    button: view.phase === 'over' ? null : view.button,
    sb: view.phase === 'over' || view.street !== 'preflop' ? null : view.small_blind,
    bb: view.phase === 'over' || view.street !== 'preflop' ? null : view.big_blind,
    active: view.events.active.map((e) => e.id), myChaos: [...(view.you?.chaos_hand ?? [])],
    deciding: deciding === null || view.phase === 'over' ? null : placeOf(n, me, deciding),
    spied: spied ? { seat: spied.seat, index: spied.index, card: spied.card } : null,
    spiedSeats: [...new Set(view.spies.map((x) => x.target))], hand: view.hand,
  }
}
