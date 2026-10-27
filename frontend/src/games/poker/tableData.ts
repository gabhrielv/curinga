import { useTranslation } from 'react-i18next'
import type { PokerSeatView, PokerView } from '../../net/protocol'
import { useRewardStore } from '../../rewards/store'
import type { WildOwner } from './Board'
import { type Marker, type SpyNoteText } from './SeatPlaque'
import { clockwise } from './seating'

/** A seat as the staging draws it: stacks as they stood in the finished hand, the shown cards turning, the winners lit. */
export interface StagedSeat {
  seat: PokerSeatView
  faceUp?: (string | null)[]
  rank?: string
  outcome: 'won' | 'lost' | null
}

/**
 * What both poker tables draw (the phone's and the desktop's), worked out once: who sits where,
 * what each seat shows (the live hand, or the finished hand the reward layer is staging), my
 * cards, my hand, who spied whom, whose wild each board card is, and whose decision the table
 * waits on.
 */
export function useTableData(view: PokerView, names: string[]) {
  const { t, i18n } = useTranslation()
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  const you = view.you
  const me = you ? view.seats[you.seat] : undefined
  const held = useRewardStore((s) => s.held)
  const reveal = useRewardStore((s) => s.reveal)
  const order = clockwise(view.seats.length, you?.seat ?? null)
  const name = (seat: number) => names[seat] ?? `#${seat + 1}`
  // Whose each played card is, as the chaos cartouche says it ("jogada por …"); mine is "você".
  const playedBy = view.seats.map((s) => (you && s.seat === you.seat ? t('poker.you') : name(s.seat)))

  // Everyone sees who spied whom (`spies`); only the spy sees the card (`you.spied`). One Espiã per spy.
  const spyNotes = (seat: number): SpyNoteText[] => view.spies.filter((s) => s.target === seat).map((s) => ({
    spy: s.spy, text: you && s.spy === you.seat ? t('poker.spied') : t('poker.spiedBy', { spy: name(s.spy), target: name(seat) }),
  }))
  const spiedMe: SpyNoteText[] = you
    ? view.spies.filter((s) => s.target === you.seat).map((s) => ({ spy: s.spy, text: t('poker.spiedYou', { spy: name(s.spy) }) }))
    : []
  // The card I spied lies face up first among the target's cards (2, or 3 with Três cartas); which of
  // them it was is not in the view.
  const spiedIndex = (seat: number): number | null => (you?.spied?.seat === seat && view.seats[seat]!.cards > 0 ? 0 : null)
  const faceUp = (seat: number): (string | null)[] | undefined => spiedIndex(seat) === null ? undefined
    : Array.from({ length: view.seats[seat]!.cards }, (_, i) => (i === 0 ? you!.spied!.card : null))
  const marker = (seat: number): Marker | null =>
    seat === view.button ? 'D' : seat === view.small_blind ? 'SB' : seat === view.big_blind ? 'BB' : null
  // Whose decision the table waits on: the seat to act, or, while nobody bets (`to_act` is null), the
  // seat choosing its preflop Coringa's card. Its clock is the one the table shows.
  const chooser = view.seats.find((s) => s.choosing)?.seat ?? null
  const deciding = view.to_act ?? chooser
  const myTurn = you !== null && deciding === you.seat
  const status = myTurn ? t('blackjack.yourTurn')
    : view.to_act !== null ? t('blackjack.waitingFor', { name: name(view.to_act) })
    : chooser !== null ? t('poker.choice.choosing', { name: name(chooser) })
    : null

  // A finished hand staged by the reward layer: the table draws that hand on the seats, not the live one.
  const shownBy = new Map((reveal?.last.shown ?? []).map((s) => [s.seat, s]))
  const winners = new Set((reveal?.last.pots ?? []).flatMap((p) => p.winners))
  const board = reveal ? reveal.last.board.slice(0, reveal.board) : view.board
  // Whose wild each board card is: the staged showdown's, or the live seats' still in the hand (a folded
  // seat keeps its wild in the view, as a public record, but the table no longer marks it).
  const wilds: WildOwner[] = reveal ? reveal.last.shown : view.seats.filter((s) => !s.folded)
  // Hand names wait for the whole board: during an all-in run-out they would give the result away.
  const complete = !reveal || reveal.board >= reveal.last.board.length
  const staged = (seat: number): StagedSeat | null => {
    if (!reveal) return null
    const data = view.seats[seat]!
    const shown = shownBy.get(seat)
    const delta = reveal.results ? 0 : (reveal.last.deltas[seat] ?? 0)
    return {
      seat: { ...data, chips: data.chips + data.bet - delta, bet: 0, folded: false, all_in: false, cards: 0, eliminated: reveal.results && data.eliminated },
      faceUp: shown ? (reveal.flipped ? shown.cards : [null, null]) : undefined,
      rank: shown && reveal.flipped && complete ? t(`poker.hands.${shown.rank}`) : undefined,
      outcome: reveal.results && shown ? (winners.has(seat) ? 'won' : 'lost') : null,
    }
  }
  // My live hand (I may be deciding in it while a finished hand is staged); none once the match is over.
  const live = view.phase !== 'over'
  const hole = live && me && !me.folded ? (you?.hole ?? []) : []
  const handRank = live ? (you?.hand_rank ?? null) : null
  const staging = reveal !== null
  // The hand the table draws: motion keys carry it, so a new hand remounts every card.
  const hand = reveal ? reveal.last.hand : view.hand
  const myStaged = reveal && you ? shownBy.get(you.seat) : undefined
  return {
    t, format, you, me, held, reveal, staging, order, name, playedBy, spyNotes, spiedMe, spiedIndex, faceUp, marker, deciding, status,
    board, wilds, complete, staged, live, hole, handRank, inverted: view.inverted, hand, myStaged,
  }
}

export type TableData = ReturnType<typeof useTableData>
