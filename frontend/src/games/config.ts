import type { BlackjackRoomConfig, ChessRoomConfig, Game, PokerRoomConfig } from '../net/protocol'

export type { BlackjackRoomConfig, ChessRoomConfig, EventsMode, Game, PokerRoomConfig, RoomConfig } from '../net/protocol'

/** The games the hub offers (chess joins with its table). */
export const GAMES: Game[] = ['blackjack', 'poker']

/** The forms' starting values: the server's defaults (spec §7.1, F2 §3.1, F3 §3.1). */
export const DEFAULT_CONFIGS: { blackjack: BlackjackRoomConfig; poker: PokerRoomConfig; chess: ChessRoomConfig } = {
  blackjack: { game: 'blackjack', seats: 4, total_rounds: 10, events_mode: 'random', chosen_events: [], fill_with_bots: true },
  poker: {
    game: 'poker', seats: 4, starting_chips: 1000, hand_limit: 30, blind_speed: 'normal',
    events_mode: 'random', chosen_events: [], fill_with_bots: true,
  },
  chess: {
    game: 'chess', seats: 2, clock: '10+5', ai_level: 'club',
    events_mode: 'random', chosen_events: [], fill_with_bots: true,
  },
}

export function eventName(t: (key: string) => string, id: string): string {
  return t(`events.${id}.name`)
}
