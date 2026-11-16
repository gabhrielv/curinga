import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as bets from './bets'
import { makeTable, SCENARIOS, type ScenarioName } from './harness'
import { chaosKey, chaosPoses, pickPose } from './place'

beforeEach(() => { vi.useFakeTimers(); gsap.ticker.remove(gsap.updateRoot) })
afterEach(() => {
  gsap.globalTimeline.clear()
  gsap.ticker.add(gsap.updateRoot)
  vi.useRealTimers()
})

const view = (name: ScenarioName, i: number) => SCENARIOS[name].views.at(i)!
/** A table at rest on a view, for my seat. */
async function at(name: ScenarioName, i: number, o: { reduced?: boolean } = {}) {
  const t = makeTable({ seat: SCENARIOS[name].seat, ...o })
  await t.feed([view(name, i)])
  return t
}
const mine = (t: Awaited<ReturnType<typeof at>>) => t.scene.world.piles.bet[0]!.shown

describe('my chips in the circle while bets are open', () => {
  it('a tray chip arcs into my circle, lands with a clack and a hop, and then the stack holds it', async () => {
    const t = await at('hit_stand_win', 0)
    bets.toss(t.stage, 25)
    expect(t.scene.table!.circle).toBe(25)
    expect(mine(t)).toBe(0)
    t.scene.step(0.2) // in the air, high over the felt
    const f = t.scene.table!.tosses[0]!
    expect(f.pos[1]).toBeGreaterThan(0.4)
    t.scene.step(0.3) // landed: it hops on the felt, not held yet
    expect(f.landed).toBeGreaterThan(0)
    expect(mine(t)).toBe(0)
    t.scene.step(0.3)
    expect(mine(t)).toBe(25)
    expect(t.scene.table!.tosses).toEqual([])
  })

  it('in reduced motion a chip is in the circle at once, and Repetir lays an amount chip by chip', async () => {
    const t = await at('hit_stand_win', 0, { reduced: true })
    bets.toss(t.stage, 100)
    expect(mine(t)).toBe(100)
    const moving = await at('hit_stand_win', 0)
    bets.tossAmount(moving.stage, 630)
    expect(moving.scene.table!.tosses.map((f) => f.d)).toEqual([500, 100, 25, 5])
    expect(moving.scene.table!.tosses.map((f) => f.t)).toEqual([0, -0.06, -0.12, -0.18].map((x) => expect.closeTo(x, 5)))
    moving.scene.step(2)
    expect(mine(moving)).toBe(630)
  })

  it('a view while bets are open keeps my circle\'s chips, and the view that carries my bet takes them over', async () => {
    const t = await at('hit_stand_win', 0)
    bets.toss(t.stage, 25)
    bets.toss(t.stage, 5)
    t.scene.step(0.1) // still in the air when the next view comes
    await t.feed([view('hit_stand_win', 1)])
    expect(mine(t)).toBe(30)
    // landed, and another view: still there
    await t.feed([view('hit_stand_win', 2)])
    expect(mine(t)).toBe(30)
    await t.feed([view('hit_stand_win', 6)]) // the deal: my bet of 50 in the view
    expect(mine(t)).toBe(50)
    expect(t.scene.table!.circle).toBe(0)
  })

  it('Limpar flies my circle\'s chips to my balance; my pile let go off the circle does too, and one let go on it stays', async () => {
    const t = await at('hit_stand_win', 0)
    bets.toss(t.stage, 100)
    t.scene.step(1)
    const back = bets.chipsBack(t.stage)
    expect(t.scene.world.flyers.length).toBeGreaterThan(0)
    t.scene.step(1)
    await back
    expect([mine(t), t.scene.table!.circle]).toEqual([0, 0])
    // dragged off and back on: the pile stays; off: its chips go
    bets.toss(t.stage, 25)
    bets.liftPile(t.stage, [1, 0.1, -3])
    expect(mine(t)).toBe(0)
    expect(t.scene.world.dragChips).toEqual([1, 0.1, -3])
    await bets.dropPile(t.stage, null)
    expect([mine(t), t.scene.world.dragChips]).toEqual([25, null])
    bets.liftPile(t.stage, [1, 0.1, -3])
    const off = bets.dropPile(t.stage, [-1, 0.1, 0])
    t.scene.step(1)
    await off
    expect([mine(t), t.scene.table!.circle, t.scene.world.dragChips]).toEqual([0, 0, null])
  })
})

describe('the chaos card I lift', () => {
  it('stands face up on the stage, and lies back in the fan', async () => {
    const t = await at('play_card_me', 0)
    const c = t.scene.layout!, card = () => t.scene.world.cards.get(chaosKey(1))!
    const near = (p: number[]) => p.map((x) => expect.closeTo(x, 6))
    bets.pick(t.stage, 1)
    await t.playAll()
    expect(card().p).toEqual(near(pickPose(c).p))
    bets.pick(t.stage, null)
    await t.playAll()
    const fan = chaosPoses(c, t.scene.model!, t.scene.words.format(1000).length)
    expect(card().p).toEqual(near(fan[1]!.p))
  })

  it('played from the stage, it flies to the cartouche and the stage is free', async () => {
    const t = await at('play_card_me', 0)
    bets.pick(t.stage, 0)
    await t.feed([view('play_card_me', 1)])
    expect(t.beats.filter((b) => b.step === 'played').map((b) => b.cards)).toEqual([['blackjack.moving_target']])
    expect(t.scene.table!.picked).toBeNull()
    expect([...t.scene.world.cards.keys()].filter((k) => k.startsWith('x'))).toEqual(['x0'])
  })
})
