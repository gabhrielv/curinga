import { describe, expect, it } from 'vitest'
import type { ChessNeed } from '../../../net/protocol'
import { CARD_SCENARIOS } from '../scene/harness'
import { openPick, ready, toggle } from './chooser'

const LAVA: ChessNeed = CARD_SCENARIOS.three_cards.views[0]!.you!.needs[0]! // suggests b5 e5 b4 e4
const SWAP: ChessNeed = CARD_SCENARIOS.swap_announced.views[0]!.you!.needs[0]! // suggests c3 with a8
const taps = (need: ChessNeed, squares: string) => squares.split(' ').reduce(toggle, openPick(need))

describe('choosing the squares of a card', () => {
  it('opens with the suggestion marked, ready to be played', () => {
    const pick = openPick(LAVA)
    expect(pick.chosen).toEqual(['b5', 'e5', 'b4', 'e4'])
    expect(ready(pick)).toBe(true)
  })

  it('a tap takes a square out and another puts one in', () => {
    const out = taps(LAVA, 'e5')
    expect(out.chosen).toEqual(['b5', 'b4', 'e4'])
    expect(ready(out)).toBe(false)
    expect(toggle(out, 'h6').chosen).toEqual(['b5', 'b4', 'e4', 'h6'])
  })

  it('a new square takes the place of a suggested one, never of one I put there', () => {
    expect(taps(LAVA, 'h6').chosen).toEqual(['e5', 'b4', 'e4', 'h6'])
    const mine = taps(LAVA, 'h6 g6 h5 g5')
    expect(mine.chosen).toEqual(['h6', 'g6', 'h5', 'g5'])
    expect(toggle(mine, 'h4')).toBe(mine) // full of my own: one must be taken out first
  })

  it('a suggested square I take out and put back is mine', () => {
    const pick = taps(LAVA, 'b5 b5')
    expect(pick.chosen).toEqual(['e5', 'b4', 'e4', 'b5'])
    expect(taps(LAVA, 'b5 b5 h6 h5 h4').chosen).toEqual(['b5', 'h6', 'h5', 'h4'])
  })

  it('a square that is no option changes nothing', () => {
    const pick = openPick(LAVA)
    expect(toggle(pick, 'g1')).toBe(pick)
  })

  it('of a pair, a piece takes the place of the one on its own side', () => {
    expect(openPick(SWAP).chosen).toEqual(['c3', 'a8'])
    expect(taps(SWAP, 'f3').chosen).toEqual(['a8', 'f3']) // my other knight
    expect(taps(SWAP, 'f8').chosen).toEqual(['c3', 'f8']) // the other rook of theirs
  })

  it('what cannot go with the tapped piece leaves, and the choice waits for another', () => {
    const pick = taps(SWAP, 'c6') // knight for knight is no exchange
    expect(pick.chosen).toEqual(['c6'])
    expect(ready(pick)).toBe(false)
    expect(ready(toggle(pick, 'a1'))).toBe(true)
  })

  it('walls that save from mate keep the one that must stand', () => {
    const wall = CARD_SCENARIOS.walls_save_mate.views[1]!.you!.needs[0]!
    const must = wall.sets!.reduce((all, set) => all.filter((sq) => set.includes(sq)), wall.sets![0]!)
    expect(must).toEqual(['f1'])
    const pick = ['a8', 'b8', 'c8'].reduce(toggle, openPick(wall))
    expect(pick.chosen).toHaveLength(2)
    expect(pick.chosen).toContain('f1')
    expect(ready(pick)).toBe(true)
  })

  it('every need the server sent opens ready to be played', () => {
    const needs = Object.values(CARD_SCENARIOS).flatMap(({ views }) => views.flatMap((v) => v.you?.needs ?? [])).filter((n): n is ChessNeed => Boolean(n?.count))
    expect(needs.length).toBeGreaterThan(5)
    for (const need of needs) expect(ready(openPick(need)), JSON.stringify(need.suggest)).toBe(true)
  })
})
