/** What the table draws, read from a server view once: each seat by its drawn place, the board, the
 * pot on the felt, the discs, the chaos cards, whose decision it is. The scene never decides a rule:
 * everything here is the view's. */

import type { PokerChaosPlay, PokerSeatView, PokerView } from '../../../net/protocol'
import { playedId } from '../../kit/cardId'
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
  /** The board cards that are this seat's wilds (two with a Coringa+). */
  wilds: string[]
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
  /** The chaos cards played this hand, in order ("poker.swap+" improved). */
  active: string[]
  /** My chaos hand. */
  myChaos: string[]
  /** The place whose decision the table waits on. */
  deciding: number | null
  /** Whose cards I spied; the faces I saw are in its seat's `cards`. */
  spied: { seat: number } | null
  /** The seats someone spied this hand (their cards lie apart, under the loupe). */
  spiedSeats: number[]
  /** The card of mine a run's boss sees this hand. */
  peeked: number | null
  hand: number
  /** The discard pile this hand, in play order: each Troca's cards, each Queima's burns (singed), the card a Três cartas+ left. */
  pile: { singed: boolean }[]
  /** The cards half out of the box: a Raio-X's still to come, their faces for whoever played it, backs for the
   * others; or the two of my Três cartas+, while I choose. */
  halfOut: (string | null)[]
  /** The Mordaça's ribbon is tied round the pot: a cap holds. */
  ribbon: boolean
  /** The Rede's nets and the Degrau's steps on the felt, by their owners' places, in play order. */
  objects: { kind: 'net' | 'step'; place: number }[]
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
      if (!mine && spied?.seat === seat) cards = cards.map((_, k) => (spied.both ? spied.cards[k] : k === spied.index ? spied.card : null) ?? null)
    }
    return {
      seat, place, name: names[seat] ?? `#${seat + 1}`, chips: s.chips, bet: s.bet, cards, shown: false,
      folded: s.folded, eliminated: s.eliminated, wilds: wildsOf(s),
      chaos: s.eliminated ? 0 : mine ? (view.you?.chaos_hand.length ?? 0) : s.chaos_hand_size,
    }
  })
  const deciding = view.to_act
  const bets = view.seats.reduce((t, s) => t + s.bet, 0)
  return {
    n, me, seats, board: [...view.board], inverted: view.inverted, pot: Math.max(0, view.pot - bets),
    // the blinds' discs leave with the first street's bets; once the match is over the button goes too (spec §7.8)
    button: view.phase === 'over' ? null : view.button,
    sb: view.phase === 'over' || view.street !== 'preflop' ? null : view.small_blind,
    bb: view.phase === 'over' || view.street !== 'preflop' ? null : view.big_blind,
    active: view.events.active.map(playedId), myChaos: [...(view.you?.chaos_hand ?? [])],
    deciding: deciding === null || view.phase === 'over' ? null : placeOf(n, me, deciding),
    spied: spied ? { seat: spied.seat } : null,
    spiedSeats: [...new Set(view.spies.map((x) => x.target))], peeked: view.you?.peeked ?? null, hand: view.hand,
    ...cardsMoved(view, me),
    ribbon: view.cap !== null && view.phase !== 'over',
    objects: view.phase === 'over' ? [] : view.events.active.flatMap((p) => {
      const kind = OBJECT[p.id]
      return kind && p.owner !== null ? [{ kind, place: placeOf(n, me, p.owner) }] : []
    }),
  }
}

/** The cards whose object stands by its owner's cards through the hand. */
const OBJECT: Record<string, 'net' | 'step'> = { 'poker.safety_net': 'net', 'poker.step_up': 'step' }

/** The board cards a seat's Coringa made wild. */
export const wildsOf = (s: Pick<PokerSeatView, 'wild' | 'wild2'>): string[] => [s.wild, s.wild2].filter((c) => c !== null)

/** How many cards the board has on each street. */
export const STREET_SIZE: Record<string, number> = { preflop: 0, flop: 3, turn: 4, river: 5 }

/** How many cards the i-th play of the hand took off the deck. */
function drawn(plays: readonly PokerChaosPlay[], i: number): number {
  const { id, owner, upgraded } = plays[i]!
  if (id === 'poker.burn' || id === 'poker.three_cards') return upgraded ? 2 : 1
  if (id !== 'poker.swap') return 0
  // a Troca+ changes the whole hand: three cards after a Três cartas
  return !upgraded ? 1 : plays.slice(0, i).some((p) => p.id === 'poker.three_cards' && p.owner === owner) ? 3 : 2
}

/** Whether the owner of a Três cartas+ already kept one of the two (it does nothing else before). */
export const hasPicked = (view: PokerView, owner: number | null): boolean =>
  owner !== null && !(view.seats[owner]!.in_hand && view.seats[owner]!.cards < 3)

/** What the Troca, the Queima, the Três cartas+ and the Raio-X left this hand. A card another's Raio-X shows
 * is out until the deck gives it, to the board or to a later play; mine, while the server says it is coming. */
function cardsMoved(view: PokerView, me: number | null): Pick<TableModel, 'pile' | 'halfOut'> {
  const plays = view.events.active
  const pile = plays.flatMap((p, i) => {
    const left = p.id === 'poker.three_cards' ? Number(p.upgraded && hasPicked(view, p.owner)) : drawn(plays, i)
    return Array.from({ length: left }, () => ({ singed: p.id === 'poker.burn' }))
  })
  if (view.phase === 'over') return { pile, halfOut: [] }
  const mine = view.you?.pick.length ? view.you.pick : (view.you?.xray ?? []).filter((x) => x.coming).map((x) => x.card)
  const theirs = plays.map((p, i) => {
    if (p.id !== 'poker.xray' || p.owner === me) return 0
    const since = plays.slice(i + 1).reduce((n, _, j) => n + drawn(plays, i + 1 + j), view.board.length - STREET_SIZE[p.street]!)
    return (p.upgraded ? 2 : 1) - since
  })
  return { pile, halfOut: Array.from({ length: Math.max(mine.length, ...theirs) }, (_, k) => mine[k] ?? null) }
}
