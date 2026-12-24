import type { components } from './schema'

// Room configs are the generated API schema (npm run gen:api): one definition, never out of step with the server.
export type BlackjackRoomConfig = components['schemas']['BlackjackRoomConfig']
export type PokerRoomConfig = components['schemas']['PokerRoomConfig']
export type ChessRoomConfig = components['schemas']['ChessRoomConfig']
export type RoomConfig = BlackjackRoomConfig | PokerRoomConfig | ChessRoomConfig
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

/** A chaos card of the 21, played on its owner's turn: public, in the order played.
 * `hand` is which hand of its owner it is for; null for a card of the table's or of the seat's. */
export interface BlackjackPlayView {
  id: string
  owner: number
  hand: number | null
  params: Record<string, unknown>
  upgraded: boolean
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
  /** Where the cursed card sits in `cards`, public once it is dealt. */
  cursed_at: number | null
  bust_pending: boolean
  /** Bandeira branca: the hand gave up; `refund` is the half of its bet that comes back. */
  surrendered: boolean
  refund: number
  /** What each Curinga joker ("**") in `cards` counts now, in order (1 to 11). */
  joker_values: number[]
  /** Regra dos cinco: the hand stood on its 5th card at or under the target. */
  five_card: boolean
  /** What the chaos cards played on this hand left on it: its win pays `gala` times over (1 without
   * it), five cards win `five_pays` per chip (0 off), its next `jokers_due` cards are jokers. */
  gala: number
  five_pays: number
  jokers_due: number
}

export interface SeatView {
  seat: number
  chips: number
  eliminated: boolean
  bet: number | null
  hands: HandView[]
  chaos_hand_size: number
  chaos_hand: string[] | null
  pending_discard: boolean
}

export type Outcome = 'blackjack' | 'win' | 'push' | 'lose' | 'bust' | 'surrender' | 'five_card'

export interface HandOutcomeView {
  cards: string[]
  bet: number
  total: number
  outcome: Outcome
  cursed: boolean
  cursed_at: number | null
  delta: number
  doubled: boolean
  /** The extra bet the cursed card took from this hand (0 or the hand's bet), before the seat's delta is clamped. */
  toll: number
  /** What each joker counted. */
  joker_values: number[]
  /** A surrender's half of the bet that came back (0 for any other outcome). */
  refund: number
  /** Rodada de gala: this hand's win was paid this many times over (1 without it). */
  multiplier: number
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
  dealer: { cards: string[]; total: number; busted: boolean; natural: boolean; peeked: boolean }
  seats: SeatOutcomeView[]
  /** Every chaos card played in the round, also the one that ended it. */
  plays: BlackjackPlayView[]
  /** The limit the round was settled by, and what the dealer stood on (a Limite móvel may be the
   * round's last move, and be gone from the view that brings it). */
  target: number
  dealer_threshold: number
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
  /** `peeked`: the upcard can make a natural with the round's target, so the dealer looked.
   * `hole_shown`: "you" while a Carta virada of mine shows me the hole card, and only me. */
  dealer: { cards: string[]; hidden: number; total: number | null; peeked: boolean; hole_shown: 'you' | null }
  seats: SeatView[]
  turn: { seat: number; hand: number } | null
  /** The collective cards in play, which change the table's rules for everyone. */
  events: { active: ChaosEventView[] }
  /** The chaos cards played this round, in order. */
  plays: BlackjackPlayView[]
  draft: { enabled: boolean; stake: string | null }
  shoe_remaining: number
  last_round: LastRound | null
  you: {
    seat: number
    chaos_hand: string[]
    legal: BlackjackActionKind[]
    playable_cards: number[]
    /** `max` is the seat's chips: a bet has no ceiling but the stack. */
    bet_limits: { min: number; max: number }
    /** What each of my chaos cards asks for when played now ({} for nothing). */
    needs: { choice?: number[]; hand?: number[] }[]
    /** Carta virada+: the shoe's next card, only for me. */
    next_card: string | null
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
  /** What the seat has put in this hand, public. */
  invested: number
  /** The board card this seat played its Coringa on, public; it counts as any card for this seat only. */
  wild: string | null
  /** A Coringa+'s second board card, public (null without one). */
  wild2: string | null
  /** How many face-down cards the seat holds (3 with Três cartas); the cards themselves only reach their owner. */
  cards: number
  stats: PokerStats
  /** How many chaos cards the seat holds; which ones only reach their owner. */
  chaos_hand_size: number
  chaos_hand: null
}

/** A chaos card played this hand: on which street, and `at` = how long the hand's history was then. */
export interface PokerChaosPlay extends ChaosEventView {
  street: Street
  at: number
}

/** What playing a chaos card asks for: a Coringa, which board card (`card`); an Espiã facing two or
 * more opponents, whom to spy (`target`); anything else, nothing (`{}`). */
export interface PokerCardNeeds {
  card?: string[]
  /** A Coringa+ asks for a second, different board card too. */
  card2?: string[]
  /** A Troca asks which of my hole cards goes. */
  hole?: string[]
  target?: number[]
}

/** A hand shown at the showdown: its cards (3 with Três cartas), and the board card that was this seat's wild.
 * `wild_as` is the card that wild stood for in `best`: its rank always counts, its suit only in a
 * flush or a straight flush (otherwise it is the suit the evaluator tried, so never draw it as a real card). */
export interface ShownHand {
  seat: number
  cards: string[]
  rank: HandRank
  best: string[]
  wild: string | null
  wild_as: string | null
  /** A Coringa+'s second wild, and what it stood for (as `wild_as`). */
  wild2: string | null
  wild2_as: string | null
  /** Degrau: the hand counted one category above `rank` (which stays the real one). */
  stepped: boolean
  /** Degrau: the category it counted as (null when not stepped, or above five of a kind). */
  stepped_rank: HandRank | null
  /** Degrau, not upgraded: another shown hand held `stepped_rank` for real, so it ranked below it. */
  step_sank: boolean
}
/** A finished pot; `shares` is what each winner took, aligned with `winners` (odd chips included). */
export interface PotResultView { amount: number; winners: number[]; eligible: number[]; shares: number[] }

/** The public outcome of the hand that just ended (the server deals the next one at once). */
export interface LastHand {
  hand: number
  board: string[]
  inverted: boolean
  shown: ShownHand[]
  pots: PotResultView[]
  deltas: number[]
  eliminated: number[]
  /** Rede: the chips each seat got back after losing the showdown, as the `net_refund` facts say. */
  refunds: { seat: number; amount: number }[]
}

/** `pick_card` keeps one of a Três cartas+'s two cards (`index` 0 or 1). */
export type PokerActionKind =
  | 'fold' | 'check' | 'call' | 'raise' | 'all_in' | 'play_card' | 'pick_card'
export type Street = 'preflop' | 'flop' | 'turn' | 'river'

export interface PokerView {
  game: 'poker'
  phase: 'betting' | 'over'
  hand: number
  hand_limit: number
  blinds: { small: number; big: number; level: number; next_level_in: number }
  button: number
  small_blind: number | null
  big_blind: number | null
  street: Street
  board: string[]
  inverted: boolean
  /** A Mão invertida+ was played: the next hand starts inverted too. */
  inverted_next: boolean
  pot: number
  pots: { amount: number; eligible: number[] }[]
  to_act: number | null
  current_bet: number
  min_raise_to: number
  seats: PokerSeatView[]
  /** This hand's public actions; `timed_out` marks the ones the server played when a clock ran out. */
  history: { seat: number; kind: string; amount: number; street: Street; timed_out: boolean }[]
  /** The chaos cards played this hand, each with its owner; poker announces nothing ahead. */
  events: { active: PokerChaosPlay[] }
  /** Who spied whom this hand (one Espiã per seat); the spied card only reaches the spy, in `you.spied`. */
  spies: { spy: number; target: number; both: boolean }[]
  /** The Mordaça's cap while it holds: nobody bets above `amount` (`hand`: until the hand ends, a Mordaça+). */
  cap: { owner: number; amount: number; hand: boolean } | null
  last_hand: LastHand | null
  /** The last finished hands, oldest first (last_hand is the newest): a client stages each one. */
  recent_hands: LastHand[]
  you: {
    seat: number
    hole: string[]
    hand_rank: HandRank | null
    chaos_hand: string[]
    /** Aligned with `chaos_hand`: what each card asks for when played now. */
    needs: PokerCardNeeds[]
    legal: PokerActionKind[]
    playable_cards: number[]
    to_call: number
    raise: { min: number; max: number }
    /** `index`: which of the target's face-down cards I saw (2, or 3 with Três cartas); `cards`: all I
     * saw (both with an Espiã+, `both`). */
    spied: { seat: number; card: string; index: number; both: boolean; cards: string[] } | null
    /** A Três cartas+'s two cards, to keep one of (`pick_card`); empty otherwise. */
    pick: string[]
    /** The cards a Raio-X showed me this hand; `coming` is false once dealt, burned or drawn. */
    xray: { card: string; coming: boolean }[]
    /** The index of a Mordaça of mine that may go with my call, raise or all-in now; null otherwise. */
    gag: number | null
    /** Rede: what it would give back if I lost the showdown now (0 without one played). */
    net: number
  } | null
}

/** Squares by name ("e4"); a board is 64 characters from a8 to h1, "." empty, upper case white. */
export type Square = string
export type ChessColor = 'white' | 'black'
export type ChessActionKind =
  | 'move' | 'play_card' | 'choose' | 'end_turn' | 'resign' | 'offer_draw' | 'accept_draw' | 'takeback'

export interface ChessMoveView { from: Square; to: Square; lands: Square; capture: boolean; promotion: string | null }

/** One line of the move list; a move hidden by the Fog is only its colour. */
export type ChessPly =
  | { color: ChessColor; hidden: true }
  | {
    color: ChessColor
    hidden: false
    piece: string
    from: Square
    to: Square
    lands: Square
    capture: string | null
    /** The enemy piece the Ice's slide knocked out on the landing square. */
    knocked: string | null
    promotion: string | null
    castle: 'O-O' | 'O-O-O' | null
    hint: string
    check: boolean
    mate: boolean
    fork: Square[]
    board: string
  }

export interface ChessView {
  game: 'chess'
  phase: 'playing' | 'over'
  colors: [ChessColor, ChessColor]
  to_act: number | null
  board: string
  /** In the Fog (the other side's half hidden): only my side's rights, no en passant square and
   * no 50-move count. */
  castling: string
  ep: Square | null
  halfmove: number | null
  fullmove: number
  check: Square | null
  last_move: [Square, Square] | null
  history: ChessPly[]
  clock: { ms: [number, number]; increment_ms: number } | null
  captured: [{ piece: string; burned: boolean }[], { piece: string; burned: boolean }[]]
  material: [number, number] | null
  opening: { eco: string; name: string; family: string } | null
  in_book: boolean
  /** ``locked``: pieces the Ice holds in place until it melts. */
  terrain: {
    lava: Square[]
    ice: Square[]
    locked: Square[]
    /** Muralha: squares no piece enters nor crosses (a knight jumps over them). */
    walls: Square[]
    announced: { lava: Square[]; ice: Square[] }
    /** The rank each side's pawns promote on: 8 and 1, or nearer under a Coroação. */
    promotion_ranks: { white: number; black: number }
  }
  marks: {
    burning: { square: Square; turns: number }[]
  }
  fog: { seats: number[]; since: number | null }
  events: { active: ChaosEventView[]; pending: ChaosEventView[] }
  /** How cards reach a hand (spec F3 §4.1): dealt to two people every 15 full moves, one Ice card
   * for a person facing the AI, or none with the chaos off; ``next_deal`` is the full move. */
  hand: { rule: 'deal' | 'ice' | 'none'; next_deal: number | null }
  draw_offer: number | null
  result: { winners: number[]; reason: string } | null
  seats: { seat: number; color: ChessColor; chaos_hand_size: number; chaos_hand: null }[]
  you: {
    seat: number
    color: ChessColor
    legal: ChessActionKind[]
    moves: ChessMoveView[]
    promotions: string
    memory: string | null
    takeback: boolean
    chaos_hand: string[]
    playable_cards: number[]
  } | null
}

/** A chaos card on the chess table, from the moment it is announced (wave 1 spec §12.5). Nothing here
 * depends on which card it is: the table draws any of them from these fields. */
export interface ChessCardView {
  id: string
  /** null: the table drew it. */
  owner: number | null
  upgraded: boolean
  /** false: announced, and it starts within a turn. */
  live: boolean
  /** Turns of its side left; null when no turn ends it. */
  turns: number | null
  /** The ground it covers, or will cover. */
  squares: Square[]
  /** The pieces it marks, where they stand now; `back` is what a changed one goes back to. */
  pieces: { square: Square; back: string | null }[]
  /** How many pieces it marks: more than `pieces` when one is gone, or behind the Fog. */
  marks: number
}

/** A card that was played, or drawn by the table (`seat` null), after `ply` moves of the match. */
export interface ChessPlayView {
  id: string
  seat: number | null
  ply: number
  upgraded: boolean
  squares: Square[]
}

/** What a card in my hand asks for: `count` squares among `options`, and one of `sets` when only
 * some choices are valid. `suggest` comes marked. */
export interface ChessNeed { count: number; options: Square[]; sets: Square[][] | null; suggest: Square[] }

/** A Metamorfose's offer: the piece on `square` becomes `to`, for good when `turns` is null. */
export interface ChessOffer { square: Square; from: string; to: string; turns: number | null }

/** Why a card in my hand cannot be played now. */
export const CHESS_BLOCKS = [
  'not_your_turn', 'choosing', 'second_move', 'only_a_save', 'same_card', 'announced', 'terrain',
  'already_on', 'no_choice', 'over',
] as const
export type ChessBlock = (typeof CHESS_BLOCKS)[number]

/** A chess match with the ten cards (rules version 11). The rooms play version 10 until the table
 * is done; the two views are told apart by `cards` alone. */
export interface ChessCardsView extends Omit<ChessView, 'terrain' | 'marks' | 'events' | 'hand' | 'you'> {
  /** The seat that may make a Pressa's second move now. */
  second_move: number | null
  terrain: Omit<ChessView['terrain'], 'announced'> & {
    /** Escudo: the pieces nobody can take. */
    shielded: Square[]
  }
  /** What each side's pawns may become ("qrbn", with "z" for an Amazona). */
  promotions: Record<ChessColor, string>
  cards: ChessCardView[]
  plays: ChessPlayView[]
  /** Pieces on live Lava: each burns when its side's turn comes. */
  burning: Square[]
  /** The full move the next card is dealt at; null with the chaos off. */
  hand: { next_deal: number | null }
  you: (NonNullable<ChessView['you']> & {
    /** For each card in my hand, why not now; null when it can be played. */
    blocked: (ChessBlock | null)[]
    /** What each playable card asks for; null for the others. */
    needs: (ChessNeed | null)[]
    /** I am in checkmate, and only a card of my hand saves me. */
    saving: boolean
    offers: ChessOffer[]
  }) | null
}

export type MatchView = BlackjackView | PokerView | ChessView | ChessCardsView

/** A key moment of a chess match (spec F3 §6.5); the screen words it from its kind. */
export interface ChessMoment {
  kind: 'missed_mate' | 'chaos' | 'swing'
  ply: number
  color: ChessColor
  piece: string
  square: Square
  before: number
  after: number
  mate?: number
  event?: 'burn' | 'slip' | 'swap'
}

/** The end-of-match review: white's winning chance after each move (from the start), the marks
 * from each mover's side, and up to four key moments. It never names a better move. */
export interface ChessAnalysis {
  chances: number[]
  marks: ('??' | '?' | '!' | null)[]
  moments: ChessMoment[]
}

export interface MatchResult {
  winners: number[]
  scores: Record<string, number>
  seats: string[]
  data: Record<string, unknown>
}

export type ServerMessage =
  | { type: 'room_state'; room: RoomState }
  | {
    type: 'match_view'; match_id: string; version: number; seat: number | null; view: MatchView
    deadlines: Record<string, number>
    /** When the running turn began, server time in ms (a chess clock counts from it). */
    clock_started_at: number | null
  }
  | { type: 'match_over'; match_id: string; result: MatchResult; seed: string; commit: string }
  | { type: 'match_extras'; match_id: string; analysis: ChessAnalysis }
  | ({ type: 'error' } & { error: Record<string, { message: string }> })
  | { type: 'pong' }

export type ActionPayload = {
  kind: BlackjackActionKind | PokerActionKind | ChessActionKind
  amount?: number
  index?: number
  /** A poker Coringa's board card (`play_card`, from the flop on). */
  card?: string
  /** A poker Espiã's seat. */
  target?: number
  /** The 21's cards: the number a Limite or a Dealer bêbado takes, and which of my hands
   * a card is for (`play_card`). */
  choice?: number
  hand?: number
  /** Chess: the squares a card is played on (`play_card`). */
  squares?: Square[]
  /** Poker: the chaos-hand index of the Mordaça that goes with this call, raise or all-in. */
  gag?: number
  from?: Square
  to?: Square
  promotion?: string
}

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
