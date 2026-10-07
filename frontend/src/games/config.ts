import type { components } from '../net/schema'

export type BlackjackRoomConfig = components['schemas']['BlackjackRoomConfig']
export type PokerRoomConfig = components['schemas']['PokerRoomConfig']
export type RoomConfig = BlackjackRoomConfig | PokerRoomConfig
export type Game = RoomConfig['game']
export type EventsMode = RoomConfig['events_mode']

export const GAMES: Game[] = ['blackjack', 'poker']

/** The forms' starting values: the server's defaults (spec §7.1, F2 §3.1). */
export const DEFAULT_CONFIGS: { blackjack: BlackjackRoomConfig; poker: PokerRoomConfig } = {
  blackjack: { game: 'blackjack', seats: 4, total_rounds: 10, events_mode: 'random', chosen_events: [], fill_with_bots: true },
  poker: {
    game: 'poker', seats: 4, starting_chips: 1000, hand_limit: 30, blind_speed: 'normal',
    events_mode: 'random', chosen_events: [], fill_with_bots: true,
  },
}

export function eventName(t: (key: string) => string, id: string): string {
  return t(`events.${id}.name`)
}
