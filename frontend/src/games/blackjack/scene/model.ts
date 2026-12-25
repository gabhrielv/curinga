/** What the 21's table draws, read from a server view once: each seat by its drawn place, the
 * crupiê, the round's rule and what the active events change. The scene never decides a rule and
 * evaluates no hand: every total, every outcome and everything I may do is the view's. */

import type { BlackjackView, HandView } from '../../../net/protocol'
import { baseId, playedId } from '../../kit/cardId'
import type { DrunkVariant, PrintMarks, PrintRules } from './print'

/** A seat's name and, for a bot, its personality (the medallion's tone). */
export interface SeatInfo { name: string; style: string | null }

export const EVENT = {
  moving: 'blackjack.moving_target',
  cursed: 'blackjack.cursed_card',
  drunk: 'blackjack.drunk_dealer',
  insurance: 'blackjack.bust_insurance',
  gala: 'blackjack.gala_round',
  flag: 'blackjack.white_flag',
  free: 'blackjack.free_split',
  faceUp: 'blackjack.face_up',
  five: 'blackjack.five_card_rule',
  joker: 'blackjack.joker',
} as const
/** The 21's chaos cards, in the card atlas's order. */
export const CHAOS_IDS = [
  EVENT.moving, EVENT.cursed, EVENT.drunk, EVENT.insurance, EVENT.gala, EVENT.flag, EVENT.free, EVENT.faceUp, EVENT.five, EVENT.joker,
] as const

export interface HandModel {
  cards: string[]
  bet: number
  total: number
  soft: boolean
  doubled: boolean
  stood: boolean
  busted: boolean
  /** Where the cursed card sits in `cards`. */
  cursedAt: number | null
  /** Regra dos cinco: it stood on its fifth card at or under the target. */
  five: boolean
  /** Bandeira branca: it gave up; `refund` is the half of its bet that came back. */
  surrendered: boolean
  refund: number
  /** Curinga: what each joker in `cards` counts now, in order. */
  jokers: number[]
  /** What the chaos cards played on this hand left on it: its win pays `gala` times over (1 without
   * it), five cards win (`fiveOn`), its next `jokersDue` cards are jokers. */
  gala: number
  fiveOn: boolean
  jokersDue: number
}

export interface SeatModel {
  seat: number
  place: number
  name: string
  style: string | null
  chips: number
  /** Its bet while bets are open (null: none yet). */
  bet: number | null
  eliminated: boolean
  hands: HandModel[]
  /** Chaos cards it holds (the count; mine are drawn as cards). */
  chaos: number
  /** The individual cards it played whose effect lasts, in order (its medallion shows the last one's
   * figure), an improved one with its "+". None for the seat at the foot, whose circle and objects show them. */
  marks: string[]
}

export interface TableModel {
  n: number
  /** The seat drawn at the foot: mine, or seat 0 for a spectator. */
  me: number
  spectator: boolean
  /** By drawn place: 0 the foot, then the play order. */
  seats: SeatModel[]
  /** The crupiê's cards as I may see them: a face, or null for a back. `frost`: under my Carta virada
   * the hole card lies face down as frosted glass, its face behind it for my eyes only, until it turns. */
  dealer: { cards: (string | null)[]; total: number | null; frost: boolean }
  target: number
  threshold: number
  drunk: DrunkVariant | null
  /** The Limite móvel is active: the crupiê's medallion is the dial. */
  moving: boolean
  /** The cursed card is in the shoe or on the table. */
  cursed: boolean
  phase: BlackjackView['phase']
  round: number
  /** My Carta virada+: the shoe's next card, for my eyes only, until anybody draws it. */
  next: string | null
  /** Whose decision it is: a place and its hand. */
  turn: { place: number; hand: number } | null
  /** My chaos cards, face up by my hand. */
  myChaos: string[]
  /** Which of my chaos cards I may play now. */
  playable: number[]
  /** The Draft's card, face up in the crupiê's box. */
  stake: string | null
  /** The chip tray is out: bets are open and I may bet. */
  betting: boolean
  /** What my own chaos cards left at my circle this round: as the view says, deciding nothing. */
  rules: TableRules
  /** What my circle shows of my hands under those rules. */
  marks: PrintMarks
  /** The hand of mine the settlement shows large while its rung plays (three or four hands); null otherwise. */
  focus: number | null
}

export interface TableRules extends PrintRules {
  /** I played a Carta virada: its mirror stands by my circle. */
  mirror: boolean
}

/** The cards that change the whole table; the others act only for whoever plays them. */
export const COLLECTIVE: ReadonlySet<string> = new Set([EVENT.moving, EVENT.drunk, EVENT.cursed])
/** The individual cards that last past the moment they are played. */
const LASTING: ReadonlySet<string> = new Set([EVENT.gala, EVENT.free, EVENT.faceUp, EVENT.five, EVENT.joker])

/** The figures on a seat's medallion: its lasting cards, the joker's only while one is due. */
export const marksLeft = (played: readonly string[], hands: readonly Pick<HandModel, 'jokersDue'>[]): string[] =>
  played.filter((id) => LASTING.has(baseId(id)) && (baseId(id) !== EVENT.joker || hands.some((h) => h.jokersDue > 0)))

/** What the foot's own cards left at its circle this round. */
export function rulesOf(view: BlackjackView, foot: number): TableRules {
  const mine = view.plays.filter((p) => p.owner === foot).map((p) => p.id), hands = view.seats[foot]?.hands ?? []
  return {
    gala: hands.some((h) => h.gala > 1), freeSplit: mine.includes(EVENT.free), five: hands.some((h) => h.five_pays > 0),
    mirror: mine.includes(EVENT.faceUp),
  }
}

/** My circle's marks: a small circle per extra hand of a free split; a lit dot per card of the hand
 * under the five-card rule (my turn's hand, else the first not yet done, else the last; one the card
 * was played for goes before them); the ring round the hand a gala was played for. */
export function marksOf(rules: PrintRules, me: SeatModel | undefined, turn: TableModel['turn']): PrintMarks {
  const hands = me?.hands ?? []
  const playing = hands[handInPlay(hands, turn, null)]
  const hand = playing?.fiveOn ? playing : hands.find((h) => h.fiveOn) ?? playing
  const gala = hands.findIndex((h) => h.gala > 1)
  return {
    extraHands: rules.freeSplit ? Math.max(0, hands.length - 1) : 0,
    // a surrendered hand's cards went to the crupiê: its dots go out with them
    fiveLit: rules.five && !hand?.surrendered ? Math.min(5, hand?.cards.length ?? 0) : 0,
    gala: gala < 0 ? null : gala, hands: hands.length,
  }
}

/** My hand in play: my turn's, else the one the settlement shows, else the first not yet done, else the last. */
export function handInPlay(hands: readonly HandModel[], turn: TableModel['turn'], focus: number | null): number {
  if (turn?.place === 0) return turn.hand
  if (focus !== null) return focus
  const open = hands.findIndex((h) => !h.stood && !h.busted && !h.surrendered)
  return open >= 0 ? open : hands.length - 1
}
export const myHandInPlay = (m: TableModel): number => handInPlay(m.seats[0]?.hands ?? [], m.turn, m.focus)

/** A hand as the table draws it. */
export const handModel = (h: HandView): HandModel => ({ cards: [...h.cards], bet: h.bet, total: h.total, soft: h.soft, doubled: h.doubled, stood: h.stood, busted: h.busted, cursedAt: h.cursed_at, five: h.five_card, surrendered: h.surrendered, refund: h.refund, jokers: [...h.joker_values], gala: h.gala, fiveOn: h.five_pays > 0, jokersDue: h.jokers_due })

/** A copy the staging may change as it tells a view, card by card. */
export const cloneModel = (m: TableModel): TableModel => structuredClone(m)

export function modelOf(view: BlackjackView, seat: number | null, info: readonly SeatInfo[]): TableModel {
  const n = view.seats.length
  const me = seat ?? 0
  const spectator = seat === null
  // once the match is over its last round has been settled and swept: the view still holds its hands
  const ended = view.phase === 'over' || view.phase === 'discarding'
  const seats = Array.from({ length: n }, (_, place): SeatModel => {
    const s = view.seats[(me + place) % n]!
    const mine = !spectator && s.seat === me
    const hands = ended ? [] : s.hands.map(handModel)
    return {
      seat: s.seat, place, name: info[s.seat]?.name ?? `#${s.seat + 1}`, style: info[s.seat]?.style ?? null,
      chips: s.chips, bet: ended ? null : s.bet, eliminated: s.eliminated, hands,
      chaos: s.eliminated ? 0 : mine ? (view.you?.chaos_hand.length ?? 0) : s.chaos_hand_size,
      marks: ended || place === 0 ? [] : marksLeft(view.plays.filter((p) => p.owner === s.seat).map(playedId), hands),
    }
  })
  const active = (id: string) => view.events.active.find((e) => e.id === id)
  const variant = active(EVENT.drunk)?.params.variant
  const turn = view.turn && view.phase === 'playing' ? { place: (view.turn.seat - me + n) % n, hand: view.turn.hand } : null
  // once the match is over the last round's cards are swept with it
  const rules = rulesOf(ended ? { ...view, plays: [], seats: view.seats.map((s) => ({ ...s, hands: [] })) } : view, me)
  return {
    n, me, spectator, seats,
    dealer: ended ? { cards: [], total: null, frost: false } : {
      cards: [...view.dealer.cards, ...Array.from({ length: view.dealer.hidden }, () => null)], total: view.dealer.total,
      frost: view.phase === 'playing' && view.dealer.cards.length >= 2 && view.dealer.hole_shown === 'you',
    },
    target: view.target, threshold: view.dealer_threshold,
    drunk: variant === 'hit_to_18' || variant === 'stand_on_15' ? variant : null,
    moving: Boolean(active(EVENT.moving)), cursed: Boolean(active(EVENT.cursed)),
    phase: view.phase, round: view.round, turn,
    next: view.phase === 'playing' ? (view.you?.next_card ?? null) : null,
    myChaos: spectator ? [] : [...(view.you?.chaos_hand ?? [])],
    playable: view.you?.legal.includes('play_card') ? [...view.you.playable_cards] : [],
    // once the match is over the Draft's card has gone to whoever took it
    stake: ended ? null : view.draft.stake,
    betting: !spectator && view.phase === 'betting' && (view.you?.legal.includes('bet') ?? false),
    rules, marks: marksOf(rules, seats[0], turn), focus: null,
  }
}
