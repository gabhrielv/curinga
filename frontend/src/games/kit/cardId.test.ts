import { describe, expect, it } from 'vitest'
import { baseId, isUpgraded, playedId } from './cardId'

describe("a chaos card's id", () => {
  it('a run\'s improved card is the same card with a "+"', () => {
    expect([isUpgraded('poker.swap'), isUpgraded('poker.swap+')]).toEqual([false, true])
    expect([baseId('poker.swap'), baseId('poker.swap+')]).toEqual(['poker.swap', 'poker.swap'])
  })

  it('the server names a play by its card and says apart that it was improved', () => {
    expect(playedId({ id: 'poker.swap', upgraded: true })).toBe('poker.swap+')
    expect(playedId({ id: 'poker.swap', upgraded: false })).toBe('poker.swap')
    expect(playedId({ id: 'poker.swap+', upgraded: true })).toBe('poker.swap+')
    expect(playedId({ id: 'chess.lava' })).toBe('chess.lava')
  })
})
