export type EventsMode = 'off' | 'chosen' | 'random' | 'draft'

export interface BlackjackRoomConfig {
  game: 'blackjack'
  seats: number
  total_rounds: 10 | 15 | 20
  events_mode: EventsMode
  chosen_events: string[]
  fill_with_bots: boolean
}

export interface LobbySeat {
  user_id: string
  name: string
  connected: boolean
}

export interface MatchSeat {
  kind: 'user' | 'bot'
  name: string
  user_id: string | null
  connected: boolean
  bot_controlled: boolean
}

export interface RoomState {
  id: string
  game: 'blackjack'
  config: BlackjackRoomConfig
  host_id: string
  closed: boolean
  lobby: (LobbySeat | null)[]
  members: { user_id: string; name: string }[]
  match: { id: string; commit: string; version: number; finished: boolean; seats: MatchSeat[] } | null
}

export interface ChaosEventView {
  id: string
  params: Record<string, unknown>
  owner: number | null
  remaining: number
}

export interface HandView {
  cards: string[]
  bet: number
  total: number
  soft: boolean
  doubled: boolean
  stood: boolean
  busted: boolean
  cursed: boolean
  bust_pending: boolean
}

export interface SeatView {
  seat: number
  chips: number
  eliminated: boolean
  bet: number | null
  hands: HandView[]
  insurance_uses: number
  chaos_hand_size: number
  chaos_hand: string[] | null
  pending_discard: boolean
}

export type Outcome = 'blackjack' | 'win' | 'push' | 'lose' | 'bust'

export interface HandOutcomeView {
  cards: string[]
  bet: number
  total: number
  outcome: Outcome
  cursed: boolean
  delta: number
}

/** `bet` is the initial bet (before a double or a split); null for an eliminated seat. */
export interface SeatOutcomeView {
  seat: number
  bet: number | null
  delta: number
  hands: HandOutcomeView[]
}

/** The public outcome of the round that just settled (the server opens the next one at once). */
export interface LastRound {
  round: number
  deltas: number[]
  dealer_total: number
  dealer_busted: boolean
  dealer: { cards: string[]; total: number; busted: boolean; natural: boolean }
  seats: SeatOutcomeView[]
}

export type BlackjackActionKind =
  | 'bet' | 'hit' | 'stand' | 'double' | 'split' | 'use_insurance' | 'accept_bust' | 'play_card' | 'discard_card'

export interface BlackjackView {
  game: 'blackjack'
  phase: 'betting' | 'playing' | 'discarding' | 'over'
  round: number
  total_rounds: number
  target: number
  dealer_threshold: number
  min_bet: number
  max_bet: number
  dealer: { cards: string[]; hidden: number; total: number | null }
  seats: SeatView[]
  turn: { seat: number; hand: number } | null
  events: { active: ChaosEventView[]; pending: ChaosEventView[] }
  draft: { enabled: boolean; stake: string | null }
  shoe_remaining: number
  last_round: LastRound | null
  you: {
    seat: number
    chaos_hand: string[]
    legal: BlackjackActionKind[]
    playable_cards: number[]
    bet_limits: { min: number; max: number }
  } | null
}

export interface MatchResult {
  winners: number[]
  scores: Record<string, number>
  seats: string[]
  data: Record<string, unknown>
}

export type ServerMessage =
  | { type: 'room_state'; room: RoomState }
  | { type: 'match_view'; match_id: string; version: number; seat: number | null; view: BlackjackView; deadlines: Record<string, number> }
  | { type: 'match_over'; match_id: string; result: MatchResult; seed: string; commit: string; replay_url: string }
  | ({ type: 'error' } & { error: Record<string, { message: string }> })
  | { type: 'pong' }

export type ActionPayload = { kind: BlackjackActionKind; amount?: number; index?: number }

export type ClientMessage =
  | { type: 'join_room'; token: string }
  | { type: 'leave_room' }
  | { type: 'take_seat'; seat: number }
  | { type: 'leave_seat' }
  | { type: 'update_config'; config: BlackjackRoomConfig }
  | { type: 'start_match' }
  | { type: 'intent'; match_id: string; expected_version: number; action: ActionPayload }
  | { type: 'close_room' }
  | { type: 'ping' }
