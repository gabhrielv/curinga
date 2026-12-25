/** What a room and a run know about the match being played, and how both keep it. */

import { api, unwrap } from '../net/api'
import { ApiError } from '../net/errors'
import type { ChessAnalysis, MatchResult, MatchView, ServerMessage } from '../net/protocol'

export interface MatchSnapshot {
  id: string
  version: number
  seat: number | null
  view: MatchView
  /** seat -> epoch ms when that seat times out (visual countdown only; the server decides) */
  deadlines: Record<string, number>
}

export interface MatchOver {
  matchId: string
  result: MatchResult
  seed: string
  commit: string
}

/** A chess match's end-of-match review, which arrives after match_over (spec F3 §6.5). */
export interface MatchExtras {
  matchId: string
  analysis: ChessAnalysis
}

/** The match after a view of it arrives; null when a newer one is already here. */
export function snapshotOf(
  msg: Extract<ServerMessage, { type: 'match_view' }>, current: MatchSnapshot | null, now: number,
): MatchSnapshot | null {
  if (current && current.id === msg.match_id && current.version > msg.version) return null
  const deadlines = Object.fromEntries(
    Object.entries(msg.deadlines ?? {}).map(([seat, seconds]) => [seat, now + seconds * 1000]),
  )
  return { id: msg.match_id, version: msg.version, seat: msg.seat, view: msg.view, deadlines }
}

/** False only when the server says the session is gone; unknown (server down) counts as signed in. */
export async function stillSignedIn(): Promise<boolean> {
  try {
    await unwrap(api.GET('/api/me'))
    return true
  } catch (err) {
    return !(err instanceof ApiError && err.status === 401)
  }
}
