/** A square as both boards say it (the flat board's cells, the 3D table's keyboard squares), read
 * from the server's view alone: the piece on it, the Fog, the terrain, a piece the Ice holds or the
 * Lava burns. */

import type { ChessView } from '../../net/protocol'
import { fogged } from './book'
import type { Choice } from './cards/chooser'
import type { TableView } from './tableView'

type Translate = (key: string, vars?: Record<string, unknown>) => string

const FILES = 'abcdefgh'

/** The piece standing on a square ("e4"), as the view's board has it. */
export function pieceOn(view: ChessView, name: string): { kind: string; white: boolean } | null {
  const ch = view.board[(8 - Number(name[1])) * 8 + FILES.indexOf(name[0]!)]
  if (!ch || ch === '.') return null
  return { kind: ch.toLowerCase(), white: ch === ch.toUpperCase() }
}

/** What a card made of the piece on a square for a time: what it is now, what it goes back to, in how many turns. */
export function changedPiece(view: TableView, name: string): { kind: string; back: string; turns: number } | null {
  const piece = pieceOn(view, name)
  for (const card of view.cards) {
    const back = card.pieces.find((p) => p.square === name)?.back
    if (piece && back) return { kind: piece.kind, back, turns: card.turns ?? 0 }
  }
  return null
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
  if (view.terrain.lava.includes(name)) extra.push(t('chess.terrain.lava'))
  if (view.terrain.ice.includes(name)) extra.push(t('chess.terrain.ice'))
  if (view.terrain.announced.lava.includes(name)) extra.push(t('chess.terrain.annLava'))
  if (view.terrain.announced.ice.includes(name)) extra.push(t('chess.terrain.annIce'))
  if (view.terrain.locked.includes(name)) extra.push(t('chess.terrain.held'))
  if (view.marks.burning.some((b) => b.square === name)) extra.push(t('chess.terrain.burning'))
  label = [label, ...extra].join(', ')
  if (mark === 'selected') return t('chess.selected', { label })
  if (mark === 'dest') return t('chess.dest', { label })
  if (mark === 'open') return t('chess.choose.open', { label })
  if (mark === 'chosen') return t('chess.choose.chosen', { label })
  return label
}
