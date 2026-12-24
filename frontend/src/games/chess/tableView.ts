/** The view the chess table reads. While the rooms play rules version 10 and the ten cards (version 11)
 * get their table, both arrive here and leave with the fields of both, so each part of the table can move
 * to the new ones on its own. Version 11's rooms are turned on last, and this file goes away then. */

import type { ChaosEventView, ChessCardsView, ChessCardView, ChessView, Square } from '../../net/protocol'

export type TableView = ChessView & ChessCardsView & {
  /** The match has the ten cards (rules version 11). */
  ten: boolean
}

const TERRAIN = { 'chess.lava': 'lava', 'chess.ice': 'ice', 'chess.wall': 'walls' } as const
const seen = new WeakMap<ChessView | ChessCardsView, TableView>()

/** The same object for the same view, so effects that watch it run once. */
export function tableView(view: ChessView | ChessCardsView): TableView {
  if ('ten' in view) return view as TableView
  let out = seen.get(view)
  if (!out) seen.set(view, out = 'cards' in view ? fromTen(view) : fromThree(view))
  return out
}

function fromTen(view: ChessCardsView): TableView {
  const event = (card: ChessCardView): ChaosEventView => ({
    id: card.id, owner: card.owner, remaining: card.turns ?? 0, params: { squares: card.squares },
  })
  const announced = (id: string) => view.cards.filter((card) => !card.live && card.id === id).flatMap((card) => card.squares)
  return {
    ...view,
    ten: true,
    events: { active: view.cards.filter((card) => card.live).map(event), pending: view.cards.filter((card) => !card.live).map(event) },
    marks: { burning: view.burning.map((square) => ({ square, turns: 1 })) },
    terrain: { ...view.terrain, announced: { lava: announced('chess.lava'), ice: announced('chess.ice') } },
    hand: { ...view.hand, rule: view.hand.next_deal === null ? 'none' : 'deal' },
  }
}

function fromThree(view: ChessView): TableView {
  const card = (event: ChaosEventView, live: boolean): ChessCardView => {
    const kind = TERRAIN[event.id as keyof typeof TERRAIN]
    const announced = kind === 'lava' || kind === 'ice' ? view.terrain.announced[kind] : []
    const squares: Square[] = kind ? (live ? view.terrain[kind] : announced) : []
    return { id: event.id, owner: event.owner, upgraded: event.id.endsWith('+'), live, turns: event.remaining, squares, pieces: [], marks: 0 }
  }
  const you = view.you
  const mine = you?.promotions ?? 'qrbn'
  return {
    ...view,
    ten: false,
    second_move: null,
    terrain: { ...view.terrain, shielded: [] },
    promotions: { white: 'qrbn', black: 'qrbn', ...(you ? { [you.color]: mine } : {}) },
    cards: [...view.events.active.map((e) => card(e, true)), ...view.events.pending.map((e) => card(e, false))],
    plays: [],
    burning: view.marks.burning.map((b) => b.square),
    you: you && {
      ...you,
      blocked: you.chaos_hand.map((_, i) => (you.playable_cards.includes(i) ? null : view.to_act === you.seat ? 'announced' : 'not_your_turn')),
      needs: you.chaos_hand.map(() => null),
      saving: false,
      offers: [],
    },
  }
}
