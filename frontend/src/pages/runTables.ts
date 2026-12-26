/** The tables' code, each on its own: it comes only when its game is played. */

import { PHONE } from '../design/phone'
import { useMedia } from '../design/useMedia'
import { hasWebGL2 } from '../design/webgl'
import type { Game } from '../net/protocol'

export const TABLES = {
  chess: () => import('../games/chess/ChessTable').then((m) => ({ default: m.ChessTable })),
  poker: () => import('../games/poker/PokerTable').then((m) => ({ default: m.PokerTable })),
  blackjack: () => import('../games/blackjack/BlackjackEngineTable').then((m) => ({ default: m.BlackjackEngineTable })),
}

/** Whether a game is drawn by the engine here: the 21 is on a phone with WebGL 2, and flat everywhere else. */
export function useEngine(game: Game | undefined): boolean {
  const phone = useMedia(PHONE)
  return game !== 'blackjack' || (phone && hasWebGL2())
}

/** Brings a table's code while the pen still walks. One that fails is asked again by the table itself. */
export const preload = (game: Game) => void TABLES[game]().catch(() => {})
