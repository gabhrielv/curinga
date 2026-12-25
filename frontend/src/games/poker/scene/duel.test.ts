import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PokerView } from '../../../net/protocol'
import { Q, type Vec3 } from '../../kit/render/math'
import { frameOf } from './build'
import { makeTable, SCENARIOS, tableOf } from './harness'
import { chaosHandPose, peekPose } from './place'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  gsap.globalTimeline.clear()
  gsap.globalTimeline.timeScale(1)
  vi.useRealTimers()
})

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }
const faceUp = (q: [number, number, number, number]) => Q.rot(q, [0, 1, 0])[1] > 0
const ME = 0, RIVAL = 1

describe("a run's fight on the poker table", () => {
  it("no hourglass stands by anyone: a fight has no clock", async () => {
    const { views } = SCENARIOS.duel
    for (const phone of [false, true]) {
      const timed = makeTable({ phone })
      await timed.feed(views.slice(0, 1))
      expect(timed.scene.world.hg.vis, 'a room has one').toBe(1)
      const t = makeTable({ phone, clock: false })
      await t.feed(views.slice(0, 5), () => { expect(t.scene.world.hg.vis).toBe(0) })
      // the lamp and the plate still say whose turn it is
      expect(t.scene.world.signs[RIVAL]!.on).toBe(1)
    }
  })

  it('the loupe of A Cartomante rests on the card of mine she sees, clear of its corner, for the whole hand', async () => {
    const [before, seen] = SCENARIOS.duel_peek.views as [PokerView, PokerView]
    const at = seen.you!.peeked!
    for (const phone of [false, true]) {
      const t = makeTable({ phone })
      await t.feed([before])
      expect(t.scene.world.peek.vis).toBe(0)
      await t.feed([seen])
      const { peek } = t.scene.world
      const card = t.stage.card(`s${ME}:${at}`), other = t.stage.card(`s${ME}:${1 - at}`)
      expect(peek.vis).toBeGreaterThan(0.5)
      // over her card, not over the other one
      expect(Math.hypot(peek.p[0] - card.p[0], peek.p[2] - card.p[2])).toBeLessThan(0.5 * card.s)
      expect(Math.hypot(peek.p[0] - other.p[0], peek.p[2] - other.p[2])).toBeGreaterThan(0.6 * card.s)
      // the rank and the suit in the card's corner stay in sight: the ring is under and right of them
      const local = Q.rot([-card.q[0], -card.q[1], -card.q[2], card.q[3]], [peek.p[0] - card.p[0], peek.p[1] - card.p[1], peek.p[2] - card.p[2]])
      expect(local[0]).toBeGreaterThan(0)
      expect(local[2]).toBeGreaterThan(0)
      // it is drawn, with its lens; and it leaves with the hand
      const drawn = () => frameOf(t.scene.world, t.scene.renderer.camera, { w: 390, h: 844 }).draws.filter((d) => d.mesh === 'loupe' || d.mesh === 'lens').flatMap((d) => d.items).length
      expect(drawn()).toBe(2)
      await t.feed([{ ...seen, you: { ...seen.you!, peeked: null } }])
      expect(drawn()).toBe(0)
    }
  })

  it('she looks at it as soon as my cards are dealt: the loupe leaves her plate', async () => {
    const [before, seen] = SCENARIOS.duel_peek.views as [PokerView, PokerView]
    const t = makeTable({ phone: true })
    await t.feed([before])
    const w = t.scene.world, way: Vec3[] = []
    w.peek = new Proxy(w.peek, { set: (o, k, v) => { if (k === 'p') way.push([...(v as Vec3)]); return Reflect.set(o, k, v) } })
    await t.feed([seen])
    const plate = w.geo[RIVAL]!.sign
    expect(Math.hypot(way[0]![0] - plate[0], way[0]![2] - plate[1])).toBeLessThan(0.01)
    expect(way.at(-1)).toEqual(peekPose(w, seen.you!.peeked!, 2).p)
  })

  it("the card O Barão gets for my ask is seen going from the house's box to his plate", async () => {
    const [before, after] = SCENARIOS.duel_gift.views as [PokerView, PokerView]
    const t = makeTable({ phone: true })
    await t.feed([before])
    const w = t.scene.world
    expect(w.signs[RIVAL]!.chaos).toBe(2)
    t.ctl.apply(after, {})
    await flush()
    gsap.updateRoot(gsap.globalTimeline.time() + 0.2)
    const gift = [...w.cards.values()].find((c) => c.key.startsWith('gift') && c.vis)!
    expect(gift.code).toBeNull() // only its back
    expect(gift.back).not.toBe(w.cards.get(`s${RIVAL}:0`)!.back) // the chaos back, not a playing card's
    expect(w.signs[RIVAL]!.chaos).toBe(2) // counted once it lands
    await t.settle()
    expect(w.signs[RIVAL]!.chaos).toBe(3)
    expect([...w.cards.values()].some((c) => c.key.startsWith('gift') && c.vis)).toBe(false)
  })

  it('the card I keep comes to my hand and turns up there', async () => {
    const [, offer, mine] = SCENARIOS.duel.views as [PokerView, PokerView, PokerView]
    const t = makeTable({ phone: true })
    await t.feed([offer])
    const moves = vi.spyOn(t.stage, 'moveCard')
    await t.feed([mine])
    const card = t.stage.card('h0')
    expect(card.code).toBe(mine.you!.chaos_hand[0])
    expect(faceUp(card.q)).toBe(true)
    expect(card.p).toEqual(chaosHandPose(t.scene.world, 0).p)
    expect(moves.mock.calls.filter(([c]) => c.key === 'h0').length).toBeGreaterThan(0)
    expect(tableOf(t.scene).seats[ME]!.chaosBacks).toBe(1)
  })

  it('cards dealt with a new hand are seen coming too, each to its seat', async () => {
    const [before, seen] = SCENARIOS.duel_peek.views as [PokerView, PokerView] // hand 3: one for me
    expect([before.you!.chaos_hand.length, seen.you!.chaos_hand.length]).toEqual([0, 1])
    const t = makeTable({ phone: true })
    await t.feed([before])
    const moves = vi.spyOn(t.stage, 'moveCard')
    await t.feed([seen])
    const order = moves.mock.calls.map(([c]) => c.key)
    expect(order).toContain('h0')
    expect(order.indexOf('h0')).toBeGreaterThan(order.lastIndexOf(`s${ME}:1`)) // after my two cards
  })

  it('a card dealt with a new hand and played before my turn is seen coming once, then going', async () => {
    const [before, seen] = SCENARIOS.duel_peek.views as [PokerView, PokerView]
    const raised = { seat: RIVAL, kind: 'call', amount: seen.blinds.big, street: 'preflop' as const, timed_out: false }
    const played: PokerView = { ...seen, history: [...seen.history, raised], events: { active: [{ id: 'poker.burn', owner: RIVAL, street: 'preflop', at: seen.history.length }] } as unknown as PokerView['events'] }
    const t = makeTable({ phone: true })
    await t.feed([before])
    const moves = vi.spyOn(t.stage, 'moveCard')
    await t.feed([played]) // one dealt and one played: still one in hand
    const keys = moves.mock.calls.map(([c]) => c.key)
    expect(keys.filter((k) => k.startsWith('gift'))).toHaveLength(1)
    expect(keys.filter((k) => k === 'x0')).not.toHaveLength(0)
    expect(t.scene.world.signs[RIVAL]!.chaos).toBe(seen.seats[RIVAL]!.chaos_hand_size)
  })
})
