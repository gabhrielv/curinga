import { describe, expect, it } from 'vitest'
import recorded from '../games/chess/fixtures/cards.json'
import deck from '../games/chess/fixtures/deck.json'
import { CHESS_BLOCKS, type ChessCardsView } from './protocol'

/** The protocol's chess types against what the server really sends (cards.json, written by
 * backend/scripts/chess_view_fixtures.py). JSON has no literal types nor tuples, so both are
 * loosened first; a field that is missing, renamed or of another kind does not compile. */
type Loose<T> =
  T extends string ? string
  : T extends boolean ? boolean
  : T extends readonly (infer U)[] ? Loose<U>[]
  : T extends object ? { [K in keyof T]: Loose<T[K]> }
  : T
type Keys<T> = T extends unknown ? keyof T : never

const scenarios: Record<string, { seat: number; views: Loose<ChessCardsView>[] }> = recorded
type Sent = (typeof recorded)[keyof typeof recorded]['views'][number]

// And nothing the server sends is left out of the types.
type Extra<Got, Known> = Exclude<Keys<Got>, Keys<Known>>
type You = NonNullable<ChessCardsView['you']>
type Unknown =
  | Extra<Sent, ChessCardsView>
  | Extra<Sent['you'], You>
  | Extra<Sent['terrain'], ChessCardsView['terrain']>
  | Extra<Sent['cards'][number], ChessCardsView['cards'][number]>
  | Extra<Sent['plays'][number], ChessCardsView['plays'][number]>
  | Extra<Sent['you']['offers'][number], You['offers'][number]>
// Names here what the types do not know: `never` while they know it all.
const unknown: [Unknown] extends [never] ? null : Unknown = null

describe('the ten cards in the protocol', () => {
  it('describes every recorded view', () => {
    expect(Object.keys(scenarios).length).toBeGreaterThan(25)
    expect(unknown).toBeNull()
    for (const { views } of Object.values(scenarios)) for (const view of views) expect(view.cards).toBeDefined()
  })

  it('knows every reason the engine gives for a card that cannot be played', () => {
    expect([...CHESS_BLOCKS]).toEqual(deck.blocks)
  })
})
