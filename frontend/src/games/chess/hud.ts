/** What the chess table's plates, cartouche and actions show, read from the server's view. */

import type { ChessAnalysis, ChessView } from '../../net/protocol'
import { KIND_TYPE, VAL } from './scene/state'

export interface HudData {
  mySeat: number | null
  oppSeat: number
  myColor: 'white' | 'black'
  oppColor: 'white' | 'black'
  myTurn: boolean
  over: boolean
  iWon: boolean
  draw: boolean
  /** What I took minus what was taken from me (the Lava's victims included). */
  advantage: number
  /** No chaos at all in this match. */
  pure: boolean
  active: ChessView['events']['active'][number] | null
  pending: ChessView['events']['pending'][number] | null
  /** Neither side is in the Fog nor is any chaos live or coming: Stockfish plays this position. */
  clean: boolean
}

export function hudData(view: ChessView): HudData {
  const mySeat = view.you?.seat ?? null
  const oppSeat = mySeat === null ? 1 : 1 - mySeat
  const myColor = mySeat === null ? 'white' : view.colors[mySeat]!
  const worth = (seat: number) => (view.captured[seat] ?? []).reduce((sum, c) => { const kind = KIND_TYPE[c.piece]; return sum + (kind ? VAL[kind] : 0) }, 0)
  const advantage = mySeat === null ? 0 : worth(mySeat) - worth(oppSeat)
  const winners = view.result?.winners ?? []
  const clean = !view.events.active.length && !view.events.pending.length && !view.fog.seats.length
    && !view.terrain.lava.length && !view.terrain.ice.length
  return {
    mySeat, oppSeat, myColor, oppColor: myColor === 'white' ? 'black' : 'white',
    myTurn: mySeat !== null && view.to_act === mySeat && view.phase === 'playing',
    over: view.phase === 'over',
    iWon: mySeat !== null && winners.length === 1 && winners[0] === mySeat,
    draw: winners.length === 2,
    advantage,
    pure: view.hand.rule === 'none' && !view.events.active.length && !view.events.pending.length,
    active: view.events.active[0] ?? null,
    pending: view.events.pending[0] ?? null,
    clean,
  }
}

/** The review's key moments as the book writes them ("12. a partida virou (62% → 31%)"). */
export function reviewLines(analysis: ChessAnalysis, t: (key: string, vars?: Record<string, unknown>) => string): string[] {
  return analysis.moments.map((m) => t(`chess.moment.${m.kind === 'chaos' ? `chaos_${m.event ?? 'swap'}` : m.kind}`, {
    n: Math.floor(m.ply / 2) + 1, mate: m.mate ?? 0, before: Math.round(m.before), after: Math.round(m.after),
  }))
}

/** Each side's time in seconds right now: the view's count, and the side to move running down to
 * its deadline. In a pause (since ``pausedAt``) it stands at what it had left then; after the end
 * it stops. Null when the match has no clock. */
export function clocksNow(view: ChessView, deadline: number | null, now: number, pausedAt: number | null): Record<'w' | 'b', number> | null {
  if (!view.clock) return null
  const out = { w: 0, b: 0 }
  view.colors.forEach((c, seat) => { out[c === 'white' ? 'w' : 'b'] = view.clock!.ms[seat]! / 1000 })
  const toMove = runningSide(view, false)
  if (toMove && deadline !== null) out[toMove] = Math.max(0, (deadline - (pausedAt ?? now)) / 1000)
  return out
}

/** The side whose clock runs: the one to move, while the match is played and not paused. */
export function runningSide(view: ChessView, paused: boolean): 'w' | 'b' | null {
  if (!view.clock || view.phase !== 'playing' || paused || view.to_act === null) return null
  return view.colors[view.to_act] === 'white' ? 'w' : 'b'
}
