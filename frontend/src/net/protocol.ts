import type { components } from './schema'

// Room configs are the generated API schema (npm run gen:api): one definition, never out of step with the server.
export type BlackjackRoomConfig = components['schemas']['BlackjackRoomConfig']
export type PokerRoomConfig = components['schemas']['PokerRoomConfig']
export type RoomConfig = BlackjackRoomConfig | PokerRoomConfig
export type Game = RoomConfig['game']
export type EventsMode = RoomConfig['events_mode']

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
  /** A poker bot's personality ("rock", "maniac", "fisher"), shown translated. */
  bot_style: string | null
}

export interface RoomState {
  id: string
  game: Game
  config: RoomConfig
  host_id: string
  closed: boolean
  lobby: (LobbySeat | null)[]
  members: { user_id: string; name: string }[]
  match: { id: string; commit: string; version: number; finished: boolean; seats: MatchSeat[] } | null
  /** The table is paused (spec §6, Pausa): who paused it and, with friends, when it resumes on its own. */
  paused?: { by: string; name: string; resume_in: number | null } | null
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

export type HandRank =
  | 'high_card' | 'pair' | 'two_pair' | 'three_of_a_kind' | 'straight' | 'flush' | 'full_house'
  | 'four_of_a_kind' | 'straight_flush' | 'five_of_a_kind'

export const HAND_RANKS: HandRank[] = [
  'high_card', 'pair', 'two_pair', 'three_of_a_kind', 'straight', 'flush', 'full_house',
  'four_of_a_kind', 'straight_flush', 'five_of_a_kind',
]

export interface PokerStats { hands: number; vpip: number; pfr: number; showdowns: number }

export interface PokerSeatView {
  seat: number
  chips: number
  eliminated: boolean
  in_hand: boolean
  folded: boolean
  all_in: boolean
  bet: number
  /** How many face-down cards the seat holds; the cards themselves only reach their owner. */
  cards: number
  stats: PokerStats
  chaos_hand_size: number
  chaos_hand: null
  pending_discard: boolean
  /** Replays only: every seat's cards. */
  hole?: string[]
}

export interface ShownHand { seat: number; cards: string[]; rank: HandRank; best: string[] }
/** A finished pot; `shares` is what each winner took, aligned with `winners` (odd chips included). */
export interface PotResultView { amount: number; winners: number[]; eligible: number[]; shares: number[] }

/** The public outcome of the hand that just ended (the server deals the next one at once). */
export interface LastHand {
  hand: number
  board: string[]
  wild_index: number | null
  inverted: boolean
  shown: ShownHand[]
  pots: PotResultView[]
  deltas: number[]
  eliminated: number[]
}

export type PokerActionKind = 'fold' | 'check' | 'call' | 'raise' | 'all_in' | 'play_card' | 'discard_card'
export type Street = 'preflop' | 'flop' | 'turn' | 'river'

export interface PokerView {
  game: 'poker'
  phase: 'betting' | 'discarding' | 'over'
  hand: number
  hand_limit: number
  blinds: { small: number; big: number; level: number; doubled: boolean; next_level_in: number }
  button: number
  small_blind: number | null
  big_blind: number | null
  street: Street
  board: string[]
  wild_index: number | null
  inverted: boolean
  pot: number
  pots: { amount: number; eligible: number[] }[]
  to_act: number | null
  current_bet: number
  min_raise_to: number
  seats: PokerSeatView[]
  /** This hand's public actions; `timed_out` marks the ones the server played when a clock ran out. */
  history: { seat: number; kind: string; amount: number; street: Street; timed_out: boolean }[]
  events: { active: ChaosEventView[]; pending: ChaosEventView[] }
  draft: { enabled: boolean; stake: string | null }
  spy: { spy: number; target: number; card?: number } | null
  last_hand: LastHand | null
  /** The last finished hands, oldest first (last_hand is the newest): a client stages each one. */
  recent_hands: LastHand[]
  you: {
    seat: number
    hole: string[]
    hand_rank: HandRank | null
    chaos_hand: string[]
    legal: PokerActionKind[]
    playable_cards: number[]
    to_call: number
    raise: { min: number; max: number }
    spied: { seat: number; card: string } | null
  } | null
}

export type MatchView = BlackjackView | PokerView

export interface MatchResult {
  winners: number[]
  scores: Record<string, number>
  seats: string[]
  data: Record<string, unknown>
}

export type ServerMessage =
  | { type: 'room_state'; room: RoomState }
  | { type: 'match_view'; match_id: string; version: number; seat: number | null; view: MatchView; deadlines: Record<string, number> }
  | { type: 'match_over'; match_id: string; result: MatchResult; seed: string; commit: string; replay_url: string }
  | ({ type: 'error' } & { error: Record<string, { message: string }> })
  | { type: 'pong' }

export type ActionPayload = { kind: BlackjackActionKind | PokerActionKind; amount?: number; index?: number }

export type ClientMessage =
  | { type: 'join_room'; token: string }
  | { type: 'leave_room' }
  | { type: 'take_seat'; seat: number }
  | { type: 'leave_seat' }
  | { type: 'update_config'; config: RoomConfig }
  | { type: 'start_match' }
  | { type: 'intent'; match_id: string; expected_version: number; action: ActionPayload }
  | { type: 'pause_match' }
  | { type: 'resume_match' }
  | { type: 'close_room' }
  | { type: 'ping' }
