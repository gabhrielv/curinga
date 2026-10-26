import { useTranslation } from 'react-i18next'
import type { PokerSeatView, PokerView } from '../../net/protocol'
import { useRewardStore } from '../../rewards/store'
import { type Marker } from './SeatPlaque'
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
 * cards, my hand, and whose decision the table waits on.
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
  const spy = view.spy

  const spyNote = (seat: number): string | undefined => {
    if (!spy || spy.target !== seat) return undefined
    return you && spy.spy === you.seat ? t('poker.spied') : t('poker.spiedBy', { spy: name(spy.spy), target: name(seat) })
  }
  const spiedIndex = (seat: number): number | null =>
    you?.spied && you.spied.seat === seat && view.seats[seat]!.cards === 2 ? (spy?.card ?? 0) : null
  const faceUp = (seat: number): (string | null)[] | undefined => {
    const index = spiedIndex(seat)
    if (index !== null) return [index === 0 ? you!.spied!.card : null, index === 1 ? you!.spied!.card : null]
    return undefined
  }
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
  const wild = reveal
    ? (reveal.last.wild_index !== null && reveal.last.wild_index < reveal.board ? reveal.last.wild_index : null)
    : view.wild_index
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
    t, format, you, me, held, reveal, staging, order, name, spyNote, spiedIndex, faceUp, marker, deciding, status,
    board, wild, complete, staged, live, hole, handRank, inverted: view.inverted, hand, myStaged,
  }
}

export type TableData = ReturnType<typeof useTableData>
