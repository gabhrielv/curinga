import { describe, expect, it } from 'vitest'
import type { BlackjackView, ChaosEventView } from '../../../net/protocol'
import { OWN_SCENARIOS, type OwnScenarioName } from './harness'
import { EVENT } from './model'
import { whyNot } from './why'

const at = (name: OwnScenarioName, i: number): BlackjackView => structuredClone(OWN_SCENARIOS[name].views[i]!)
const EVENT_ON: Omit<ChaosEventView, 'id'> = { params: {}, remaining: 1, owner: 0 }
/** The view with one more card in my hand, none of them playable: what the server says of it is the test's. */
const holding = (v: BlackjackView, id: string): BlackjackView => ({ ...v, you: { ...v.you!, chaos_hand: [id], playable_cards: [], needs: [{}] } })

describe('why a chaos card of mine cannot be played now', () => {
  it('says nothing of a card the server lets me play', () => {
    expect(whyNot(at('gala_win', 8), 0)).toBeNull()
  })

  it('off my turn, and while bets are open, it waits for my turn', () => {
    expect(whyNot(at('gala_win', 0), 0)).toBe('turn')
    expect(whyNot(at('gala_win', 6), 0)).toBe('turn')
  })

  it('the insurance comes by itself on a bust; the others wait out a bust', () => {
    expect(whyNot(at('insurance_bust', 0), 0)).toBe('insurance')
    expect(whyNot(holding(at('insurance_bust', 9), EVENT.gala), 0)).toBe('bust')
  })

  it('one of each type a round, and one collective card of a kind for the table', () => {
    const played = at('gala_win', 9)
    expect(played.plays!.map((p) => p.id)).toEqual([EVENT.gala])
    expect(whyNot(holding(played, EVENT.gala), 0)).toBe('once')
    // another seat's limit, glass or curse stands for everyone
    const mine = at('gala_win', 8)
    for (const [id, why] of [[EVENT.moving, 'limit'], [EVENT.drunk, 'drunk'], [EVENT.cursed, 'cursed']] as const) {
      const v = holding(mine, id)
      v.events.active = [{ ...EVENT_ON, id }]
      expect(whyNot(v, 0), id).toBe(why)
    }
  })

  it('the flag and the free split need my first two cards, and the split the chips for a second bet', () => {
    const v = at('gala_win', 8)
    expect(whyNot(holding(v, EVENT.flag), 0)).toBe('firstTwo')
    expect(whyNot(holding(v, EVENT.free), 0)).toBe('firstTwo')
    const poor = holding(v, EVENT.free), seat = poor.seats[poor.you!.seat]!
    seat.chips = seat.hands[0]!.bet + 1
    expect(whyNot(poor, 0)).toBe('chips')
    const full = holding(v, EVENT.free), mine = full.seats[full.you!.seat]!
    mine.hands = Array.from({ length: 4 }, () => mine.hands[0]!)
    expect(whyNot(full, 0)).toBe('fourHands')
  })

  it('a card for a hand says when none of mine can take it', () => {
    expect(whyNot(holding(at('gala_win', 8), EVENT.five), 0)).toBe('noHand')
    expect(whyNot(holding(at('gala_win', 8), EVENT.joker), 0)).toBe('noHand')
  })
})
