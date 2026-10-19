/** The score book read from the server's views alone: the moves (the Fog's hidden ones as "…"),
 * the chaos it notes between two views and the words of the end. The table inks it on the book
 * model; the flat board writes the same book as text. */

import type { ChessView } from '../../net/protocol'
import { san } from './notation'

export type Side = 'w' | 'b'
export type Translate = (key: string, vars?: Record<string, unknown>) => string

export interface BookMoves {
  /** One row per full move: white's and black's moves as the book writes them. */
  rows: [string | null, string | null][]
  /** "row:column" of the moves the Fog still hides. */
  hidden: Set<string>
}

export function bookMoves(view: Pick<ChessView, 'history'>, locale: string): BookMoves {
  const rows: BookMoves['rows'] = [], hidden = new Set<string>()
  for (const ply of view.history) {
    const text = san(ply, locale)
    if (ply.color === 'white') rows.push([text, null])
    else {
      const row = rows[rows.length - 1]
      if (!row || row[1] !== null) rows.push([null, text]); else row[1] = text
    }
    if (ply.hidden) hidden.add(rows.length - 1 + ':' + (ply.color === 'white' ? 0 : 1))
  }
  return { rows, hidden }
}

export type ChaosKind = 'lava' | 'ice' | 'fog'
export interface BookEvent { kind: ChaosKind; how: 'opened' | 'card' | 'mine' }

export function chaosKind(id: string): ChaosKind | null {
  return id === 'chess.lava' ? 'lava' : id === 'chess.ice' ? 'ice' : id === 'chess.fog' ? 'fog' : null
}

/** The Fog is on me: the other side's half is hidden from me. */
export const fogged = (v: ChessView) => Boolean(v.you && v.fog.seats.includes(v.you.seat) && v.phase === 'playing')
/** The Fog is on the other side only (a Fog I played). */
export const oppFogged = (v: ChessView) => Boolean(v.you && v.fog.seats.includes(1 - v.you.seat) && v.phase === 'playing')

/** The match's length in full moves (the book's and the end's count). */
export const fullMoves = (v: Pick<ChessView, 'history'>) => Math.ceil(v.history.length / 2)

/** What the book notes as the table opens on a view: the chaos already live. */
export function openingEvents(view: ChessView): BookEvent[] {
  return view.events.active.flatMap((e) => { const kind = chaosKind(e.id); return kind ? [{ kind, how: 'opened' as const }] : [] })
}

/** What the book notes between two views: terrain that opened, the Fog falling on me (or only on
 * the other side, when the card was mine), a card played. */
export function bookEvents(prev: ChessView, next: ChessView): BookEvent[] {
  const out: BookEvent[] = []
  for (const kind of ['lava', 'ice'] as const) {
    const was = new Set(prev.terrain[kind])
    if (next.terrain[kind].some((sq) => !was.has(sq))) out.push({ kind, how: 'opened' })
  }
  const fogNow = fogged(next)
  if (fogNow && !fogged(prev)) out.push({ kind: 'fog', how: 'opened' })
  if (oppFogged(next) && !oppFogged(prev) && !fogNow) out.push({ kind: 'fog', how: 'mine' })
  for (const e of next.events.pending) {
    if (e.owner === null || prev.events.pending.some((p) => p.id === e.id && p.owner === e.owner)) continue
    const kind = chaosKind(e.id)
    if (kind) out.push({ kind, how: 'card' })
  }
  return out
}

/** The book's line for a chaos event. */
export function eventWords(t: Translate, kind: ChaosKind, how: BookEvent['how']): string {
  if (how === 'card') return t(`chess.events.card${kind === 'lava' ? 'Lava' : kind === 'ice' ? 'Ice' : 'Fog'}`)
  if (how === 'mine') return t('chess.events.myFog')
  return t(`chess.events.${kind}`)
}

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
