import { describe, expect, it } from 'vitest'
import { pokerSeat, pokerView } from '../games/poker/fixtures'
import type { PokerView } from '../net/protocol'
import { newActions } from './actions'

type Line = PokerView['history'][number]
const line = (seat: number, kind: string, amount: number, street: Line['street'] = 'flop', timed_out = false): Line => ({ seat, kind, amount, street, timed_out })
const BLINDS = [line(1, 'small_blind', 20, 'preflop'), line(2, 'big_blind', 40, 'preflop')]

describe('newActions', () => {
  it('reads what was done since the last view of the same hand', () => {
    const prev = pokerView({ history: BLINDS })
    const next = pokerView({ history: [...BLINDS, line(0, 'call', 40, 'preflop'), line(1, 'fold', 20, 'preflop')] })
    expect(newActions(prev, next)).toEqual([
      { seat: 0, kind: 'call', amount: 40, added: 40, heavy: false, timedOut: false },
      { seat: 1, kind: 'fold', amount: 20, added: 0, heavy: false, timedOut: false },
    ])
  })

  it('tells an opening bet from a raise, and a raise as big as the pot', () => {
    const street = pokerView({ street: 'flop', pot: 240, seats: [pokerSeat(0), pokerSeat(1), pokerSeat(2)], history: BLINDS })
    const bet = newActions(street, pokerView({ history: [...BLINDS, line(0, 'raise', 80)] }))[0]!
    expect(bet).toMatchObject({ kind: 'bet', added: 80, heavy: false })
    const raise = newActions(street, pokerView({ history: [...BLINDS, line(0, 'raise', 80), line(1, 'raise', 300)] }))[1]!
    expect(raise).toMatchObject({ kind: 'raise', amount: 300, added: 300, heavy: true }) // 300 into a pot of 240
  })

  it('marks what the server played when a clock ran out', () => {
    const next = pokerView({ history: [...BLINDS, line(0, 'fold', 0, 'preflop', true)] })
    expect(newActions(pokerView({ history: BLINDS }), next)[0]).toMatchObject({ kind: 'fold', timedOut: true })
  })

  it('reads nothing across hands or without a previous view', () => {
    expect(newActions(null, pokerView({ history: BLINDS }))).toEqual([])
    expect(newActions(pokerView({ hand: 11, history: [] }), pokerView({ hand: 12, history: BLINDS }))).toEqual([])
  })
})
