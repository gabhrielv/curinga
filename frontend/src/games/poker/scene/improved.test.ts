import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { placeOfSeat } from '../../kit/scene/world'
import { cellOf } from '../faces'
import { makeTable, SCENARIOS, type ScenarioName, tableOf } from './harness'

// A run's improved cards ("+") as the table tells them, over the server's own views. That every step of every
// scenario ends equal to its view, and that nothing touches anything, is in snap.test and sync.test.

/** The first view with the card played (a Mordaça goes with a call or a raise, not on its own). */
const playedAt = (name: ScenarioName) => SCENARIOS[name].views.findIndex((v) => v.events.active.length > 0)
/** The table fed up to that view, or `past` views beyond it. */
async function played(name: ScenarioName, past = 0) {
  const t = makeTable()
  const say = vi.spyOn(t.stage, 'plateSay')
  await t.feed(SCENARIOS[name].views.slice(0, playedAt(name) + 1 + past))
  return { t, say, view: SCENARIOS[name].views[playedAt(name) + past]!, table: tableOf(t.scene) }
}
const said = (say: { mock: { calls: unknown[][] } }) => say.mock.calls.map(([, words]) => words)

describe("a run's improved cards on the felt", () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  it('the played card shows its improved face and back, and so does the one in my hand', async () => {
    const before = makeTable()
    await before.feed(SCENARIOS.plus_burn_mine.views.slice(0, 1))
    expect([before.stage.card('h0').cell, before.stage.card('h0').back]).toEqual([cellOf('poker.burn+'), cellOf('chaosBack+')])
    const { t } = await played('plus_burn_mine')
    expect([t.stage.card('x0').cell, t.stage.card('x0').back]).toEqual([cellOf('poker.burn+'), cellOf('chaosBack+')])
    // the Coringa+ in the fan is the joker, on the improved back
    const wild = await played('plus_wild_mine')
    expect([wild.t.stage.card('x0').cell, wild.t.stage.card('x0').back]).toEqual([cellOf('joker'), cellOf('chaosBack+')])
    // a card as it came keeps the back it had
    const plain = makeTable()
    await plain.feed(SCENARIOS.burn_then_turn.views.slice(0, 1))
    expect([...plain.scene.world.cards.values()].filter((c) => c.vis && c.key.startsWith('h')).map((c) => c.back)).not.toContain(cellOf('chaosBack+'))
  })

  it("the card leaves my hand, not from under it", async () => {
    const t = makeTable()
    await t.feed(SCENARIOS.plus_swap_mine.views.slice(0, 1))
    const from = [...t.stage.card('h0').p]
    const move = vi.spyOn(t.stage, 'moveCard')
    const starts: number[][] = []
    move.mockImplementationOnce((c, to, o) => { starts.push([...c.p]); move.mockRestore(); return t.stage.moveCard(c, to, o) })
    await t.feed(SCENARIOS.plus_swap_mine.views.slice(1, 2))
    expect(starts[0]).toEqual(from)
  })

  it('Troca+: both of my cards go, and both of another\'s', async () => {
    const mine = await played('plus_swap_mine')
    expect(mine.table.seats[1]!.cards).toEqual(mine.view.you!.hole)
    expect(mine.t.scene.world.cards.get('pile1')?.vis).toBe(true)
    const theirs = await played('plus_swap_bot')
    expect(theirs.t.scene.world.cards.get('pile1')?.vis).toBe(true)
    expect(said(theirs.say)).toContain('swapped all')
  })

  it('Queima+: two singed cards in the pile', async () => {
    for (const name of ['plus_burn_mine', 'plus_burn_bot'] as const) expect((await played(name)).table.burned, name).toBe(2)
  })

  it('Raio-X+: two cards half out of the box, and each one taken leaves the other', async () => {
    const mine = await played('plus_xray_mine')
    expect(mine.table.halfOut).toEqual(mine.view.you!.xray.map((x) => x.card))
    expect((await played('plus_xray_bot')).table.halfOut).toEqual([null, null])
    expect((await played('plus_xray_bot', 1)).table.halfOut).toEqual([null])     // the turn came
    expect((await played('plus_xray_burned_bot', 2)).table.halfOut).toEqual([null]) // a Queima took the first
    expect((await played('plus_xray_burned_bot', 4)).table.halfOut).toEqual([])  // and the turn the other
  })

  it('a card drawn by another play is not half out any more: the swap takes the very card the Raio-X shows', async () => {
    const views = structuredClone(SCENARIOS.xray_other.views)
    const at = views.findIndex((v) => v.events.active.length > 0), shown = views[at]!
    const swapped = structuredClone(shown)
    swapped.events.active.push({ id: 'poker.swap', owner: 0, params: {}, remaining: 1, street: shown.street, at: shown.history.length, upgraded: false })
    const t = makeTable()
    await t.feed(views.slice(0, at + 1))
    expect(tableOf(t.scene).halfOut).toEqual([null])
    await t.feed([swapped])
    expect(tableOf(t.scene).halfOut).toEqual([])
  })

  it('Espiã+: both cards open for the spy only, the loupe over the two', async () => {
    const mine = await played('plus_spy_mine')
    expect(mine.table.seats[2]!.cards).toEqual(mine.view.you!.spied!.cards)
    const [a, b] = [0, 1].map((k) => mine.t.stage.card(`s2:${k}`).p[0])
    expect(mine.t.scene.world.loupe.p[0]).toBeCloseTo((a! + b!) / 2, 3)
    expect((await played('plus_spy_bot')).table.seats[2]!.cards).toEqual(['9C', '9D']) // mine, the one spied on
  })

  it('with two cards half out of the box, the edge with the index of each one is in sight', async () => {
    for (const phone of [false, true]) {
      const t = makeTable({ phone })
      await t.feed(SCENARIOS.plus_three_mine.views.slice(0, playedAt('plus_three_mine') + 1))
      const [first, second] = [0, 1].map((k) => t.stage.card(`ray${k}`).p)
      expect(first![2] - second![2], `${phone}`).toBeGreaterThan(0.28)
      // out of the box's front on the phone, the lower corner shows; out of its side on the desktop, the upper one
      expect(first![1] > second![1], `${phone}`).toBe(phone)
    }
  })

  it("the loupe of an Espiã+ leaves both cards' indexes in sight", async () => {
    for (const phone of [false, true]) {
      const t = makeTable({ phone })
      await t.feed(SCENARIOS.plus_spy_mine.views.slice(0, playedAt('plus_spy_mine') + 1))
      const { loupe } = t.scene.world, screen = (p: readonly number[]) => t.scene.renderer.toScreen(p[0]!, p[1]!, p[2]!)
      const at = screen(loupe.p), radius = 0.34 * t.scene.renderer.camera.scale
      for (const k of [0, 1]) {
        const [x, y, z] = t.stage.card(`s2:${k}`).p
        const index = screen([x - 0.22, y, z + 0.32])
        expect(Math.hypot(index[0]! - at[0]!, index[1]! - at[1]!), `card ${k}${phone ? ' on the phone' : ''}`).toBeGreaterThan(radius)
      }
    }
  })

  it('Coringa+: my two cards burn into jokers; another\'s are both on its plate', async () => {
    const mine = await played('plus_wild_mine')
    const { wild, wild2 } = mine.view.seats[1]!
    const lit = mine.view.board.filter((_, k) => mine.t.stage.card(`b${k}`).burn === 1)
    expect(new Set(lit)).toEqual(new Set([wild, wild2]))
    const theirs = await played('plus_wild_bot')
    expect(said(theirs.say)).toContain(`wild ${wild} ${wild2}`)
    expect(theirs.t.scene.renderer.plates.get(placeOfSeat(theirs.t.scene.world, 1))!.sub).toBe(`wild ${wild} ${wild2}`)
    // a table opened mid-hand says the same
    const opened = makeTable()
    await opened.feed([mine.view])
    expect(mine.view.board.filter((_, k) => opened.stage.card(`b${k}`).burn === 1)).toHaveLength(2)
  })

  it('Três cartas+: the two come half out for me to choose, the one I keep joins my hand and the other the pile', async () => {
    const { t, view, table } = await played('plus_three_mine')
    expect(table.halfOut).toEqual(view.you!.pick)
    expect(table.seats[1]!.cards).toEqual(view.you!.hole)
    const kept = SCENARIOS.plus_three_mine.views[playedAt('plus_three_mine') + 1]!
    const from = [...t.stage.card(`ray${view.you!.pick.indexOf(kept.you!.hole[2]!)}`).p]
    const starts = new Map<string, number[]>()
    const real = t.stage.moveCard.bind(t.stage)
    vi.spyOn(t.stage, 'moveCard').mockImplementation((c, to, o) => { if (!starts.has(c.key)) starts.set(c.key, [...c.p]); return real(c, to, o) })
    await t.feed([kept])
    const after = tableOf(t.scene)
    expect(after.halfOut).toEqual([])
    expect(after.seats[1]!.cards).toEqual(kept.you!.hole)
    expect(starts.get('s1:2')).toEqual(from)
    expect(t.stage.card('s1:2').burn).toBe(0)
    expect([t.stage.card('pile0').vis, t.stage.card('pile0').code]).toEqual([true, null])
  })

  it("another's Três cartas+ takes its third card when it has chosen, not before", async () => {
    expect((await played('plus_three_bot')).table.seats[1]!.cards).toHaveLength(2)
    const chosen = await played('plus_three_bot', 1)
    expect(chosen.table.seats[1]!.cards).toEqual([null, null, null])
    expect(chosen.t.stage.card('pile0').vis).toBe(true)
  })

  it('Mordaça+: the plate says the whole hand is locked, and the ribbon holds past the street', async () => {
    const theirs = await played('plus_gag_bot')
    expect(said(theirs.say)).toContain('locked the hand')
    const { views } = SCENARIOS.plus_gag_bot
    const later = views.findIndex((v, i) => i > playedAt('plus_gag_bot') && v.street !== theirs.view.street && v.hand === theirs.view.hand)
    const t = makeTable()
    await t.feed(views.slice(0, later + 1))
    expect(tableOf(t.scene).ribbon).toBe(true)
  })

  it('Mão invertida+: the next hand opens under the light from below', async () => {
    const { views } = SCENARIOS.plus_inverted_mine
    const next = views.findIndex((v) => v.hand > views[0]!.hand)
    expect(views[next]!.inverted).toBe(true)
    const t = makeTable()
    const place = vi.spyOn(t.scene, 'placeModel')
    const lit: number[] = []
    await t.feed(views.slice(0, next))
    place.mockImplementationOnce((m) => { lit.push(t.scene.world.fx.up); place.mockRestore(); t.scene.placeModel(m) })
    await t.feed(views.slice(next, next + 1))
    // the light came up as the hand was dealt, not at the end when the table is put as the view says
    expect(lit[0]).toBeGreaterThan(0.5)
    expect(t.scene.world.fx.up).toBeGreaterThan(0.5)
  })
})
