import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChessCardsView } from '../../../net/protocol'
import { type Choice, choiceOf, choiceOfOffers, openPick, toggle } from '../cards/chooser'
import { tableView } from '../tableView'
import { CARD_SCENARIOS, type CardScenario, makeTable } from './harness'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const at = (name: CardScenario, index: number): ChessCardsView => CARD_SCENARIOS[name].views.at(index)!
/** Starts telling a view and stops a moment later, with nothing yet at its end. */
function begin(t: ReturnType<typeof makeTable>, view: ChessCardsView): void {
  t.ctl.apply(view, null)
  ;(t.ctl as unknown as { tl: gsap.core.Timeline }).tl.time(0.1, false)
}
const upTo = (name: CardScenario, last: number) => CARD_SCENARIOS[name].views.slice(0, last + 1).map(tableView)
/** The squares under a drawn light or a terrain of this type, by name. */
const lit = (t: ReturnType<typeof makeTable>) => t.scene.st.lights.map((l) => t.scene.realName(l.f, l.r)).sort()
const ground = (t: ReturnType<typeof makeTable>, type: number) => t.scene.st.terrain.filter((x) => x.type === type && !x.dying).map((x) => t.scene.realName(x.f, x.r)).sort()

describe('choosing on the 3D board', () => {
  const lava = () => choiceOf(openPick(at('three_cards', 0).you!.needs[0]!), 3)
  const open = (choice: Choice) => {
    const t = makeTable()
    t.feed(upTo('three_cards', 0))
    t.ctl.choose(choice)
    t.settle()
    return t
  }

  it('a tap chooses a square, and no piece lifts', () => {
    const t = open(lava())
    const [f, r] = t.scene.drawn('g2')
    t.ctl.tap([f, r])
    expect(t.chosen).toEqual(['g2'])
    expect(t.scene.st.sel).toBeNull()
    t.ctl.tap(null)
    expect(t.chosen).toHaveLength(1)
    t.ctl.choose(null)
    t.ctl.tap([f, r])
    expect(t.scene.st.sel).not.toBeNull()
  })

  it('puts down the piece I had lifted', () => {
    const t = makeTable()
    t.feed(upTo('three_cards', 0))
    t.ctl.tap(t.scene.drawn('g2'))
    t.ctl.choose(lava())
    expect(t.scene.st.sel).toBeNull()
  })

  it('draws the chosen squares as the ground they will be, following each tap', () => {
    const pick = openPick(at('three_cards', 0).you!.needs[0]!)
    const t = open(choiceOf(pick, 3))
    expect(ground(t, 3)).toEqual(['b4', 'b5', 'e4', 'e5'])
    t.ctl.choose(choiceOf(toggle(pick, 'h6'), 3))
    expect(ground(t, 3)).toEqual(['b4', 'e4', 'e5', 'h6'])
    t.ctl.choose(null)
    t.settle()
    expect(t.scene.st.terrain).toEqual([])
  })

  it('the marks I chose are the ones the announced card keeps', () => {
    const t = open(lava())
    t.ctl.choose(null) // Confirmar
    t.feed([tableView(at('lava_announced', 1))])
    expect(ground(t, 3)).toEqual([...at('lava_announced', 1).cards[0]!.squares].sort())
    expect(t.scene.st.terrain.every((x) => x.p === 1)).toBe(true)
  })

  it('lights the pieces of a pair, and dims the ones that cannot be chosen', () => {
    const t = makeTable()
    t.feed(upTo('swap_announced', 0))
    t.ctl.choose(choiceOf(openPick(at('swap_announced', 0).you!.needs[0]!), 'light'))
    t.settle()
    expect(lit(t)).toEqual(['a8', 'c3'])
    expect(t.scene.st.pick.lit.has(t.scene.drawn('c3').join(':'))).toBe(true)
    expect(t.scene.st.pick.lit.has(t.scene.drawn('e1').join(':'))).toBe(false)
    expect(t.scene.st.pick.k).toBe(1)
  })

  it('shows an offered piece as what it would become, only while I look at it', () => {
    const t = makeTable(), view = at('offers', 1)
    t.feed(upTo('offers', 1))
    const pawn = t.scene.at(...t.scene.drawn('h2'))!
    t.ctl.choose(choiceOfOffers(view.you!.offers, 0))
    expect(t.scene.pieceSprite(pawn).type).toBe('bishop')
    expect(pawn.type).toBe('pawn')
    t.ctl.choose(choiceOfOffers(view.you!.offers, 1))
    expect(t.scene.pieceSprite(pawn).type).toBe('pawn')
  })

  it('my pieces wait while a card I sent has no answer', () => {
    const t = makeTable()
    t.feed(upTo('three_cards', 0))
    t.ctl.hold(true)
    t.ctl.tap(t.scene.drawn('g2'))
    expect(t.scene.st.sel).toBeNull()
    t.ctl.hold(false)
    t.ctl.tap(t.scene.drawn('g2'))
    expect(t.scene.st.sel).not.toBeNull()
  })
})

describe('a card with no scenery of its own', () => {
  it('keeps a light on its pieces while it is announced, and on its squares', () => {
    const t = makeTable()
    t.feed(upTo('swap_announced', 1))
    expect(lit(t)).toEqual(at('swap_announced', 1).cards[0]!.pieces.map((p) => p.square).concat(at('swap_announced', 1).cards[0]!.squares).sort())
    expect(lit(t).length).toBeGreaterThan(0)
  })

  it('the light goes with the card', () => {
    const t = makeTable()
    t.feed(upTo('swap_ends', 9))
    expect(t.scene.st.lights).toEqual([])
  })
})

describe("the other side's card on the 3D table", () => {
  it('stands before me until it is told, and only then does the table go on', () => {
    const t = makeTable()
    t.feed(upTo('three_cards', 1))
    begin(t, at('three_cards', 2))
    expect(t.cards).toEqual([['chess.lava', true]])
    expect(ground(t, 3)).toEqual([])
    t.settle()
    expect(t.cards).toEqual([['chess.lava', true], ['chess.lava', false]])
    expect(ground(t, 3)).toHaveLength(4)
  })

  it('a tap goes on at once', () => {
    const t = makeTable()
    t.feed(upTo('bot_plays_shield', 1))
    begin(t, at('bot_plays_shield', 2))
    t.ctl.skip()
    expect(t.cards).toEqual([['chess.shield', true], ['chess.shield', false]])
  })

  it('a card played before a move is told before it, one played after it after', () => {
    const t = makeTable()
    t.feed([tableView(at('haste_by_the_other', 1))])
    const seen: string[] = []
    t.told = (id, standing) => { if (standing) seen.push(`${id}@${t.scene.st.moves.flat().filter(Boolean).length}`) }
    t.feed([tableView(at('haste_by_the_other', 3))]) // the card and the move in one view
    expect(seen).toEqual(['chess.haste@1'])
  })

  it('mine and the one the table draws are told without standing there', () => {
    const t = makeTable()
    t.feed(upTo('shield_two', 1))
    expect(t.cards).toEqual([['chess.shield', false]])
    const drawn = makeTable()
    drawn.feed(upTo('drawn_by_the_table', 2))
    expect(drawn.cards).toEqual([['chess.wall', false]])
  })

  it('a table set again (a reconnection) tells none', () => {
    const t = makeTable()
    t.feed([tableView(at('bot_plays_shield', 2))])
    expect(t.cards).toEqual([])
  })
})
