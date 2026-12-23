/** What the 21's table draws, read from a server view once: each seat by its drawn place, the
 * crupiê, the round's rule and what the active events change. The scene never decides a rule and
 * evaluates no hand: every total, every outcome and everything I may do is the view's. */

import type { BlackjackView, HandView } from '../../../net/protocol'
import { type DrunkVariant, HOUSE_RULES, type PrintMarks, type PrintRules } from './print'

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
  /** Own-turn rules, what this hand's cards left on it: its win pays `gala` times over (1 without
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
  /** Bust insurance uses it holds. */
  insurance: number
  /** Chaos cards it holds (the count; mine are drawn as cards). */
  chaos: number
  /** Own-turn rules: the individual cards it played whose effect lasts, in order (its medallion shows
   * the last one's figure). None for the seat at the foot, whose circle and objects show them. */
  marks: string[]
}

export interface TableModel {
  n: number
  /** The seat drawn at the foot: mine, or seat 0 for a spectator. */
  me: number
  spectator: boolean
  /** By drawn place: 0 the foot, then the play order. */
  seats: SeatModel[]
  /** The crupiê's cards as I may see them: a face, or null for a back. `hole`: under the Carta virada
   * the hole card lies open with a mint rim (`mint`), or face down as frosted glass with its face behind
   * it for my eyes only (`frost`); null once it turned, or with neither. */
  dealer: { cards: (string | null)[]; total: number | null; hole: HoleLook | null }
  target: number
  threshold: number
  drunk: DrunkVariant | null
  /** The Limite móvel is active: the crupiê's medallion is the dial. */
  moving: boolean
  /** The cursed card is in the shoe or on the table. */
  cursed: boolean
  phase: BlackjackView['phase']
  round: number
  /** Whose decision it is: a place and its hand. */
  turn: { place: number; hand: number } | null
  myChaos: string[]
  /** Rules version 10: the chaos cards are played on my own turn, and lie face up by my hand. */
  ownTurn: boolean
  /** Which of my chaos cards I may play now. */
  playable: number[]
  /** The Draft's card, face up in the crupiê's box. */
  stake: string | null
  /** The chip tray is out: bets are open and I may bet. */
  betting: boolean
  /** What the wave's active events change on the table (the third arc, my circle's marks, the hole
   * card, the joker): as the view says, deciding nothing. */
  rules: TableRules
  /** What my circle shows of my hands under those rules. */
  marks: PrintMarks
  /** The hand of mine the settlement shows large while its rung plays (three or four hands); null otherwise. */
  focus: number | null
}

/** How the Carta virada shows the hole card: open for the table, or frosted for my eyes only. */
export type HoleLook = 'mint' | 'frost'

export interface TableRules extends PrintRules {
  /** Carta virada: the hole card is up for everyone, or only for my eyes (null: neither). */
  faceUp: 'all' | 'you' | null
  /** Carta virada is active, whoever sees the hole card: the peek mirror stands by the crupiê's box. */
  mirror: boolean
  /** Curinga is active. */
  joker: boolean
}

/** The cards that change the whole table; the others act only for whoever plays them. */
export const COLLECTIVE: ReadonlySet<string> = new Set([EVENT.moving, EVENT.drunk, EVENT.cursed])
/** The individual cards that last past the moment they are played. */
const LASTING: ReadonlySet<string> = new Set([EVENT.gala, EVENT.free, EVENT.faceUp, EVENT.five, EVENT.joker])

/** The figures on a seat's medallion: its lasting cards, the joker's only while one is due. */
export const marksLeft = (played: readonly string[], hands: readonly Pick<HandModel, 'jokersDue'>[]): string[] =>
  played.filter((id) => LASTING.has(id) && (id !== EVENT.joker || hands.some((h) => h.jokersDue > 0)))

/** The rules a view turns on at the foot's place: the active events' (the hole card's as the view shows
 * it to me), or under the own-turn rules what the foot's own cards left on its hands. */
export function rulesOf(view: BlackjackView, foot: number): TableRules {
  const on = (id: string) => view.events.active.some((e) => e.id === id)
  if (view.plays) {
    const mine = view.plays.filter((p) => p.owner === foot).map((p) => p.id), hands = view.seats[foot]?.hands ?? []
    return {
      gala: hands.some((h) => (h.gala ?? 1) > 1), surrender: false, freeSplit: mine.includes(EVENT.free), five: hands.some((h) => (h.five_pays ?? 0) > 0),
      faceUp: view.dealer.hole_shown ?? null, mirror: mine.includes(EVENT.faceUp), joker: false,
    }
  }
  return {
    gala: on(EVENT.gala), surrender: on(EVENT.flag), freeSplit: on(EVENT.free), five: on(EVENT.five),
    faceUp: view.dealer.hole_shown ?? null, mirror: on(EVENT.faceUp), joker: on(EVENT.joker),
  }
}

/** The rules the felt's arcs print: the active events'. An own-turn card changes only its player's
 * hand, so the arcs keep the house's. */
export const arcRules = (m: Pick<TableModel, 'ownTurn' | 'rules'>): PrintRules => (m.ownTurn ? HOUSE_RULES : m.rules)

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
export const handModel = (h: HandView): HandModel => ({ cards: [...h.cards], bet: h.bet, total: h.total, soft: h.soft, doubled: h.doubled, stood: h.stood, busted: h.busted, cursedAt: h.cursed_at, five: h.five_card, surrendered: h.surrendered, refund: h.refund, jokers: [...h.joker_values], gala: h.gala ?? 1, fiveOn: (h.five_pays ?? 0) > 0, jokersDue: h.jokers_due ?? 0 })

/** The hole card's look a Carta virada gives (`shown`, the view's `hole_shown`). */
export const holeLook = (shown: TableRules['faceUp']): HoleLook | null => (shown === 'all' ? 'mint' : shown === 'you' ? 'frost' : null)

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
      chips: s.chips, bet: ended ? null : s.bet, eliminated: s.eliminated, insurance: s.eliminated ? 0 : s.insurance_uses,
      hands,
      chaos: s.eliminated ? 0 : mine ? (view.you?.chaos_hand.length ?? 0) : s.chaos_hand_size,
      marks: ended || place === 0 ? [] : marksLeft((view.plays ?? []).filter((p) => p.owner === s.seat).map((p) => p.id), hands),
    }
  })
  const active = (id: string) => view.events.active.find((e) => e.id === id)
  const variant = active(EVENT.drunk)?.params.variant
  const turn = view.turn && view.phase === 'playing' ? { place: (view.turn.seat - me + n) % n, hand: view.turn.hand } : null
  // once the match is over the last round's cards are swept with it
  const rules = rulesOf(ended && view.plays ? { ...view, plays: [], seats: view.seats.map((s) => ({ ...s, hands: [] })) } : view, me)
  return {
    n, me, spectator, seats,
    dealer: ended ? { cards: [], total: null, hole: null } : {
      cards: [...view.dealer.cards, ...Array.from({ length: view.dealer.hidden }, () => null)], total: view.dealer.total,
      hole: view.phase === 'playing' && view.dealer.cards.length >= 2 ? holeLook(view.dealer.hole_shown) : null,
    },
    target: view.target, threshold: view.dealer_threshold,
    drunk: variant === 'hit_to_18' || variant === 'stand_on_15' ? variant : null,
    moving: Boolean(active(EVENT.moving)), cursed: Boolean(active(EVENT.cursed)),
    phase: view.phase, round: view.round, turn,
    myChaos: spectator ? [] : [...(view.you?.chaos_hand ?? [])],
    ownTurn: view.plays !== undefined,
    playable: view.you?.legal.includes('play_card') ? [...view.you.playable_cards] : [],
    // once the match is over the Draft's card has gone to whoever took it
    stake: ended ? null : view.draft.stake,
    betting: !spectator && view.phase === 'betting' && (view.you?.legal.includes('bet') ?? false),
    rules, marks: marksOf(rules, seats[0], turn), focus: null,
  }
}
