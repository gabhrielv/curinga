/** Why a chaos card of mine cannot be played now, from the view alone. The server decides what may be
 * played (`playable_cards`); this only finds the words for a card it left out, in the order its rules
 * refuse one (backend/app/engine/blackjack/plays.py `_allowed`). */

import type { BlackjackView } from '../../../net/protocol'
import { baseId } from '../../kit/cardId'
import { EVENT } from './model'

/** Each is an i18n key under `blackjack.table.why`. */
export type Why = 'turn' | 'insurance' | 'bust' | 'once' | 'limit' | 'drunk' | 'cursed' | 'firstTwo' | 'split' | 'fourHands' | 'chips' | 'noHand'

const COLLECTIVE: Record<string, Why> = { [EVENT.moving]: 'limit', [EVENT.drunk]: 'drunk', [EVENT.cursed]: 'cursed' }

export function whyNot(view: BlackjackView, index: number): Why | null {
  const you = view.you, id = baseId(you?.chaos_hand[index] ?? '')
  if (you?.legal.includes('play_card') && you.playable_cards.includes(index)) return null
  if (id === EVENT.insurance) return 'insurance'
  const seat = you ? view.seats[you.seat] : undefined
  const hand = view.phase === 'playing' && view.turn?.seat === you?.seat ? seat?.hands[view.turn!.hand] : undefined
  if (!seat || !hand) return 'turn'
  if (hand.bust_pending) return 'bust'
  if (view.plays.some((p) => p.owner === seat.seat && baseId(p.id) === id)) return 'once'
  const table = COLLECTIVE[id]
  if (table) return table
  // never a hand from a split, improved or not
  if (id === EVENT.flag) return seat.hands.length > 1 ? 'split' : 'firstTwo'
  if (id === EVENT.free) {
    if (hand.cards.length !== 2) return 'firstTwo'
    if (seat.hands.length >= 4) return 'fourHands'
    // a seat's chips still count what its hands have in play
    return seat.chips - seat.hands.reduce((a, h) => a + h.bet, 0) < hand.bet ? 'chips' : 'firstTwo'
  }
  return 'noHand'
}
