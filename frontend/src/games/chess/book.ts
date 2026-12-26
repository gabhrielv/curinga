/** The score book read from the server's view alone: the moves (the Fog's hidden ones as "…"),
 * the cards played and the words of the end. The table inks it on the book
 * model; the flat board writes the same book as text. */

import type { ChessPlayView, ChessView } from '../../net/protocol'
import { playedId } from '../kit/cardId'
import { cardWords } from './cards/deck'
import { san } from './notation'

export type Side = 'w' | 'b'
export type Translate = (key: string, vars?: Record<string, unknown>) => string

export interface BookMoves {
  /** One row per full move: white's and black's moves as the book writes them. */
  rows: [string | null, string | null][]
  /** "row:column" of the moves the Fog still hides. */
  hidden: Set<string>
}

/** The row each move is written on: white's opens one and black's closes it, so the two of a Pressa take two. */
function rowsOf(colors: string[]): number[] {
  let row = -1, open = false
  return colors.map((color) => {
    if (color === 'white' || !open) row++
    open = color === 'white'
    return row
  })
}

export function bookMoves(view: Pick<ChessView, 'history'>, locale: string): BookMoves {
  const rows: BookMoves['rows'] = [], hidden = new Set<string>(), at = rowsOf(view.history.map((ply) => ply.color))
  view.history.forEach((ply, i) => {
    const row = at[i]!, side = ply.color === 'white' ? 0 : 1
    rows[row] ??= [null, null]
    rows[row][side] = san(ply, locale)
    if (ply.hidden) hidden.add(row + ':' + side)
  })
  return { rows, hidden }
}

/** A line of the book's chaos: the card, whose it was, and the row of the move it goes with. */
export interface BookNote { after: number; text: string; who?: string }

/** Every card played so far, with the row of the move it was played at (that move may still be to come). */
export function chaosNotes(view: Pick<ChessView, 'plays' | 'history' | 'colors' | 'to_act'>): { play: ChessPlayView; after: number }[] {
  return view.plays.map((play) => {
    const mover = view.history[play.ply]?.color ?? view.colors[play.seat ?? view.to_act ?? 0] ?? 'white'
    return { play, after: rowsOf([...view.history.slice(0, play.ply).map((ply) => ply.color), mover]).at(-1)! }
  })
}

/** A card played as the book says it: its name, and whose it was. */
export function noteWords(t: Translate, view: Pick<ChessView, 'colors'>, play: Pick<ChessPlayView, 'id' | 'seat' | 'upgraded'>): Required<Omit<BookNote, 'after'>> {
  return { text: cardWords(t, playedId(play)).name, who: t(`chess.book.${play.seat === null ? 'table' : view.colors[play.seat]}`) }
}
/** The small line under a note: "Brancas · lance 3". */
export const noteBy = (t: Translate, { who, after }: BookNote): string => [who, t('chess.book.after', { n: after + 1 })].filter(Boolean).join(' · ')

/** The Fog is on me: the other side's half is hidden from me. */
export const fogged = (v: ChessView) => Boolean(v.you && v.fog.seats.includes(v.you.seat) && v.phase === 'playing')
/** The Fog is on the other side only (a Fog I played). */
export const oppFogged = (v: ChessView) => Boolean(v.you && v.fog.seats.includes(1 - v.you.seat) && v.phase === 'playing')

/** The match's length in full moves (the book's and the end's count). */
export const fullMoves = (v: Pick<ChessView, 'history'>) => Math.ceil(v.history.length / 2)

/** "1-0", "0-1" or "½-½" and the winning colour, once the match is over. */
export function score(view: ChessView): { score: string; winner: Side | null } | null {
  if (!view.result) return null
  const { winners } = view.result
  const winner = winners.length === 1 ? (view.colors[winners[0]!] === 'white' ? 'w' : 'b') : null
  return { score: winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : '½-½', winner }
}

/** The stamp over the table and the line the book writes after the score. A resignation, a
 * forfeit and the clock say who: "você abandonou" or "o adversário abandonou". */
export function endWords(t: Translate, reason: string, winner: Side | null, me: Side, moves: number): { stamp: string; why: string } {
  const stamp = t(`chess.end.stamp.${reason}`)
  const side = winner !== null && winner !== me ? 'You' : 'Them'
  const why = ['resign', 'forfeit', 'time'].includes(reason) && winner !== null ? t(`chess.end.why.${reason}${side}`) : t(`chess.end.why.${reason}`, { n: moves })
  return { stamp, why }
}
