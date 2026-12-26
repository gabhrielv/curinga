/** A square as both boards say it (the flat board's cells, the 3D table's keyboard squares), read
 * from the server's view alone: the piece on it, the Fog, what the chaos cards left there, a piece the Ice
 * holds or the Lava burns. */

import type { ChessView } from '../../net/protocol'
import { playedId } from '../kit/cardId'
import { fogged } from './book'
import type { Choice } from './cards/chooser'
import { cardWords } from './cards/deck'

type Translate = (key: string, vars?: Record<string, unknown>) => string

const FILES = 'abcdefgh'

/** The piece standing on a square ("e4"), as the view's board has it. */
export function pieceOn(view: ChessView, name: string): { kind: string; white: boolean } | null {
  const ch = view.board[(8 - Number(name[1])) * 8 + FILES.indexOf(name[0]!)]
  if (!ch || ch === '.') return null
  return { kind: ch.toLowerCase(), white: ch === ch.toUpperCase() }
}

/** What the chaos cards have on a square, on the piece there first and then on the ground: whether it acts already, its turns
 * left (null: no turn ends it), and what a changed piece goes back to. */
export interface CardMark { id: string; on: 'piece' | 'ground'; live: boolean; turns: number | null; back: string | null }

export function cardMarks(view: Pick<ChessView, 'cards'>, name: string): CardMark[] {
  const marks = view.cards.flatMap((card): CardMark[] => {
    const { live, turns, squares, pieces } = card
    const piece = pieces.find((p) => p.square === name), mark = { id: playedId(card), live, turns }
    return piece ? [{ ...mark, on: 'piece', back: piece.back }] : squares.includes(name) ? [{ ...mark, on: 'ground', back: null }] : []
  })
  return [...marks.filter((m) => m.on === 'piece'), ...marks.filter((m) => m.on === 'ground')]
}

/** What a card made of the piece on a square for a time: what it is now, what it goes back to, in how many turns. */
export function changedPiece(view: ChessView, name: string): { kind: string; back: string; turns: number } | null {
  const piece = pieceOn(view, name), mark = cardMarks(view, name).find((m) => m.back)
  return piece && mark ? { kind: piece.kind, back: mark.back!, turns: mark.turns ?? 0 } : null
}

/** Whose pawns promote on this square's rank, when a card brought it nearer than the last one. */
export function promotesHere(view: Pick<ChessView, 'terrain'>, name: string): 'w' | 'b' | null {
  const rank = Number(name[1]), { white, black } = view.terrain.promotion_ranks
  return rank === white && white !== 8 ? 'w' : rank === black && black !== 1 ? 'b' : null
}

/** In the Fog, the other side's half is hidden from me. */
export function inTheFog(view: ChessView, name: string): boolean {
  if (!fogged(view)) return false
  const rank = Number(name[1])
  return view.you?.color === 'black' ? rank <= 4 : rank >= 5
}

/** What a tap on a square would do: the piece picked up, where it may go, a square a card may cover, one
 * marked for it. */
export type SquareMark = 'selected' | 'dest' | 'open' | 'chosen'

/** A square's mark while something is chosen on the board. */
export const choiceMark = (choice: Choice, name: string): SquareMark | undefined =>
  choice.chosen.has(name) ? 'chosen' : choice.lit.has(name) ? 'open' : undefined

export function squareLabel(view: ChessView, name: string, t: Translate, mark?: SquareMark): string {
  const piece = pieceOn(view, name)
  let label: string
  if (piece) label = t('chess.square', { square: name, piece: t(`chess.named.${piece.kind}_${piece.white ? 'w' : 'b'}`) })
  else if (inTheFog(view, name)) label = t('chess.fogSquare', { square: name })
  else label = t('chess.empty', { square: name })
  const extra: string[] = []
  for (const { id, live, turns, back } of cardMarks(view, name)) {
    const card = cardWords(t, id).name
    if (!live) extra.push(t('chess.mark.next', { card }))
    else if (back) extra.push(t('chess.back', { piece: t(`chess.kind.${back}`), count: turns ?? 0 }))
    else extra.push(turns === null ? card : t('chess.mark.on', { card, count: turns }))
  }
  const side = promotesHere(view, name)
  if (side) extra.push(t(`chess.terrain.promotes_${side}`))
  if (view.terrain.locked.includes(name)) extra.push(t('chess.terrain.held'))
  if (view.burning.includes(name)) extra.push(t('chess.terrain.burning'))
  label = [label, ...extra].join(', ')
  if (mark === 'selected') return t('chess.selected', { label })
  if (mark === 'dest') return t('chess.dest', { label })
  if (mark === 'open') return t('chess.choose.open', { label })
  if (mark === 'chosen') return t('chess.choose.chosen', { label })
  return label
}
