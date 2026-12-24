import { describe, expect, it } from 'vitest'
import cards from '../games/chess/fixtures/cards.json'
import plain from '../games/chess/fixtures/views.json'
import deck from '../games/chess/cards/deck.json'
import { CHESS_BLOCKS, type ChessView } from './protocol'

/** The protocol's chess types against what the server really sends (views.json and cards.json,
 * written by backend/scripts/chess_view_fixtures.py). JSON has no literal types nor tuples, so both are
 * loosened first; a field that is missing, renamed or of another kind does not compile. */
type Loose<T> =
  T extends string ? string
  : T extends boolean ? boolean
  : T extends readonly (infer U)[] ? Loose<U>[]
  : T extends object ? { [K in keyof T]: Loose<T[K]> }
  : T
type Keys<T> = T extends unknown ? keyof T : never

const scenarios: Record<string, { seat: number; views: Loose<ChessView>[] }> = { ...plain, ...cards }
type Sent = (typeof plain)[keyof typeof plain]['views'][number] | (typeof cards)[keyof typeof cards]['views'][number]

// And nothing the server sends is left out of the types.
type Extra<Got, Known> = Exclude<Keys<Got>, Keys<Known>>
type You = NonNullable<ChessView['you']>
type Unknown =
  | Extra<Sent, ChessView>
  | Extra<Sent['you'], You>
  | Extra<Sent['terrain'], ChessView['terrain']>
  | Extra<Sent['cards'][number], ChessView['cards'][number]>
  | Extra<Sent['plays'][number], ChessView['plays'][number]>
  | Extra<Sent['you']['offers'][number], You['offers'][number]>
// Names here what the types do not know: `never` while they know it all.
const unknown: [Unknown] extends [never] ? null : Unknown = null

describe('chess in the protocol', () => {
  it('describes every recorded view', () => {
    expect(Object.keys(scenarios).length).toBeGreaterThan(50)
    expect(unknown).toBeNull()
    for (const { views } of Object.values(scenarios)) for (const view of views) expect(view.cards).toBeDefined()
  })

  it('knows every reason the engine gives for a card that cannot be played', () => {
    expect([...CHESS_BLOCKS]).toEqual(deck.blocks)
  })
})
