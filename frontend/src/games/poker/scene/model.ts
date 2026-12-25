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
  /** The card of mine a run's boss sees this hand. */
  peeked: number | null
  hand: number
  /** The discard pile this hand, in play order: each Troca's card, each Queima's burn (singed). */
  pile: { singed: boolean }[]
  /** The Raio-X's card still to come, half out of the box: its face for whoever played it, a back for the others. */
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
      if (!mine && spied && spied.seat === seat && spied.index < cards.length) cards[spied.index] = spied.card
    }
    return {
      seat, place, name: names[seat] ?? `#${seat + 1}`, chips: s.chips, bet: s.bet, cards, shown: false,
      folded: s.folded, eliminated: s.eliminated, wild: s.wild,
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
    active: view.events.active.map((e) => e.id), myChaos: [...(view.you?.chaos_hand ?? [])],
    deciding: deciding === null || view.phase === 'over' ? null : placeOf(n, me, deciding),
    spied: spied ? { seat: spied.seat, index: spied.index, card: spied.card } : null,
    spiedSeats: [...new Set(view.spies.map((x) => x.target))], peeked: view.you?.peeked ?? null, hand: view.hand,
    ...cardsMoved(view, me),
    ribbon: view.cap !== null && view.phase !== 'over',
    objects: view.phase === 'over' ? [] : view.events.active.flatMap((p) => {
      const kind = OBJECT[baseId(p.id)]
      return kind && p.owner !== null ? [{ kind, place: placeOf(n, me, p.owner) }] : []
    }),
  }
}

/** The cards whose object stands by its owner's cards through the hand. */
const OBJECT: Record<string, 'net' | 'step'> = { 'poker.safety_net': 'net', 'poker.step_up': 'step' }

const baseId = (id: string) => id.replace(/\+$/, '')

/** What the Troca, the Queima and the Raio-X left this hand. Another's Raio-X card is out while its
 * street lasts and no Queima came after it (the burn takes that very card); mine, while the server says
 * it is coming. */
function cardsMoved(view: PokerView, me: number | null): Pick<TableModel, 'pile' | 'halfOut'> {
  const plays = view.events.active
  // one card each (the upgraded plays' second cards are F4's)
  const pile = plays.filter((p) => ['poker.swap', 'poker.burn'].includes(baseId(p.id))).map((p) => ({ singed: baseId(p.id) === 'poker.burn' }))
  if (view.phase === 'over') return { pile, halfOut: [] }
  const mine = (view.you?.xray ?? []).filter((x) => x.coming).map((x) => x.card)
  const theirs = plays.some((p, i) => baseId(p.id) === 'poker.xray' && p.owner !== me && p.street === view.street
    && !plays.slice(i + 1).some((b) => baseId(b.id) === 'poker.burn' && b.street === p.street))
  return { pile, halfOut: mine.length ? mine : theirs ? [null] : [] }
}
