import { describe, expect, it } from 'vitest'
import { CARD_SCENARIOS, SCENARIOS } from './scene/harness'
import { tableView } from './tableView'

describe('the view the table reads', () => {
  it('a match with the ten cards keeps all that the server sent', () => {
    for (const { views } of Object.values(CARD_SCENARIOS)) {
      for (const view of views) {
        const { ten, events, marks, hand, terrain, ...rest } = tableView(view)
        const { hand: sentHand, terrain: sentTerrain, ...sent } = view
        expect(rest).toEqual(sent)
        expect(hand).toMatchObject(sentHand)
        expect(terrain).toMatchObject(sentTerrain)
        expect(ten).toBe(true)
        expect(events.active.length + events.pending.length).toBe(view.cards.length)
        expect(marks.burning.map((b) => b.square)).toEqual(view.burning)
      }
    }
  })

  it('a match of version 10 keeps all it had, and tells its events as cards', () => {
    for (const { views } of Object.values(SCENARIOS)) {
      for (const view of views) {
        const table = tableView(view)
        expect(table.ten).toBe(false)
        expect(table).toMatchObject(view)
        expect(table.cards.filter((card) => card.live).map((card) => card.id)).toEqual(view.events.active.map((e) => e.id))
        expect(table.cards.filter((card) => !card.live).map((card) => card.id)).toEqual(view.events.pending.map((e) => e.id))
      }
    }
  })

  it('tells the terrain that is announced, whichever version says it', () => {
    const v10 = tableView(SCENARIOS.ice_slide.views[1]!)
    expect(v10.cards).toMatchObject([{ id: 'chess.ice', live: false, squares: SCENARIOS.ice_slide.views[1]!.terrain.announced.ice }])
    const v11 = tableView(CARD_SCENARIOS.lava_announced.views.at(-1)!)
    expect(v11.terrain.announced).toEqual({ lava: v11.cards[0]!.squares, ice: [] })
  })

  it('says why a card of version 10 waits', () => {
    const mine = tableView(SCENARIOS.card_by_white.views[0]!).you!
    expect(mine.blocked).toEqual([null])
    expect(tableView(SCENARIOS.card_by_black.views[1]!).you!.blocked).toEqual(['not_your_turn'])
  })
})
