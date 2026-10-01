import type { components } from '../../net/schema'

export type BlackjackRoomConfig = components['schemas']['BlackjackRoomConfig']
export type EventsMode = BlackjackRoomConfig['events_mode']

export const DEFAULT_CONFIG: BlackjackRoomConfig = {
  game: 'blackjack', seats: 4, total_rounds: 10, events_mode: 'random', chosen_events: [], fill_with_bots: true,
}

export function eventName(t: (key: string) => string, id: string): string {
  return t(`events.${id}.name`)
}
