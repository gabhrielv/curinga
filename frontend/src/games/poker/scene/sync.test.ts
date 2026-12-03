import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Q } from '../../kit/render/math'
import { touching } from '../../kit/scene/fit'
import { footprints } from './fit'
import { expected, makeTable, paintedScenarios, SCENARIOS, type ScenarioName, tableOf } from './harness'
import { activePose, seatCardPose } from './place'
import { placeOfSeat } from '../../kit/scene/world'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  gsap.globalTimeline.clear()
  gsap.globalTimeline.timeScale(1)
  vi.useRealTimers()
})

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }
/** Microtasks until the controller is idle (reduced motion stages without any time passing). */
const idle = async (t: { ctl: { busy: boolean } }) => { for (let i = 0; i < 500 && t.ctl.busy; i++) await Promise.resolve() }
const faceUp = (q: [number, number, number, number]) => Q.rot(q, [0, 1, 0])[1] > 0

describe('the controller tells each view on the table', () => {
  it('ends every scenario with the table equal to its last view', async () => {
    for (const [name, scenario] of paintedScenarios()) {
      const t = makeTable()
      await t.feed(scenario.views, (i) => {
        expect(tableOf(t.scene), `${name} view ${i} (${scenario.steps[i]})`).toEqual(expected(scenario.views[i]!))
      })
      t.ctl.dispose()
    }
  })

  it('a card folded in one hand and dealt again in the next is drawn at its new seat, whole', async () => {
    // spec F2 §9: a card object is reused by its key hand after hand; a toss left running from the
    // fold must neither hide it nor move it once the new hand has dealt it
    const t = makeTable()
    await t.feed([SCENARIOS.fold_to_me.views[0]!])
    const cards = [t.stage.card('s1:0'), t.stage.card('s1:1')]
    t.stage.tossAway(cards) // seat 1 folds; its toss is still running...
    const dealt = t.stage.deal([{ place: placeOfSeat(t.scene.world, 1), seat: 1, cards: [null, null], mine: false }]) // ...when the next hand deals it
    // the deal lands first, then what is left of the toss ends
    for (const k of [...gsap.globalTimeline.getChildren(false, true, true)].reverse()) k.progress(1)
    await dealt
    cards.forEach((c, k) => {
      const pose = seatCardPose(t.scene.world, placeOfSeat(t.scene.world, 1), k, 2, false, false)
      expect(c.vis).toBe(true)
      expect(c.alpha).toBe(1)
      expect(c.p[0]).toBeCloseTo(pose.p[0], 6)
      expect(c.p[2]).toBeCloseTo(pose.p[2], 6)
    })
  })

  it('snaps a backlog to the newest view', async () => {
    const t = makeTable()
    const views = SCENARIOS.six_seats.views
    await t.feed([views[0]!])
    const act = vi.spyOn(t.stage, 'act')
    for (const v of views.slice(1)) t.ctl.apply(v, {})
    await t.settle()
    // one view was being told when the rest arrived; the rest were snapped at once
    expect(act.mock.calls.length).toBeLessThanOrEqual(1)
    expect(tableOf(t.scene)).toEqual(expected(views.at(-1)!))
    expect(t.live.some((l) => l.includes('"kind":"won"'))).toBe(true)
  })

  it('rolls my balance once when I win more than one pot', async () => {
    const t = makeTable()
    const views = SCENARIOS.side_pots.views
    const last = structuredClone(views.at(-1)!)
    const me = last.you!.seat
    // I take the main pot as well as the side pot (the hand is told from recent_hands)
    for (const hand of [last.last_hand!, ...last.recent_hands]) hand.pots[0]!.winners = [me]
    await t.feed([...views.slice(0, -1), last])
    expect(t.balances).toHaveLength(1)
  })

  it('gives me the decision within 1.5 s of the view that asks me', async () => {
    const t = makeTable()
    const views = SCENARIOS.six_seats.views
    await t.feed([views[0]!])
    t.ctl.apply(views[1]!, {}) // seat 5 calls; then it is my turn
    await flush()
    vi.advanceTimersByTime(1499)
    await flush()
    const early = t.ctl.myDecision
    vi.advanceTimersByTime(1)
    await flush()
    expect(early || t.ctl.myDecision).toBe(true)
    expect(t.ctl.myDecision).toBe(true)
  })

  it('a tap while the decision is not mine finishes the staging at once', async () => {
    const t = makeTable()
    const views = SCENARIOS.six_seats.views
    await t.feed(views.slice(0, 2))
    t.ctl.apply(views[2]!, {}) // I call; seat 1 is to act
    await flush()
    expect(t.ctl.busy).toBe(true)
    t.ctl.skip()
    await flush()
    expect(t.ctl.busy).toBe(false)
    expect(tableOf(t.scene)).toEqual(expected(views[2]!))
  })

  it('a hand that ended with a fold tosses away the cards of the seat that was to act', async () => {
    const t = makeTable()
    const views = SCENARIOS.fold_to_me.views
    await t.feed(views.slice(0, 3))
    const toss = vi.spyOn(t.stage, 'tossAway')
    await t.feed([views[3]!]) // seat 1 folds: the hand ends, the next one is dealt
    expect(toss.mock.calls.some(([cs]) => cs.map((c) => c.key).sort().join() === 's1:0,s1:1')).toBe(true)
  })

  it('an uncalled bet goes back to its owner before the pots are paid', async () => {
    // match_won: my all-in of 1900 is called for 80 more (100 in all); the pot is 200 and my other 1800 come back
    const t = makeTable()
    const views = SCENARIOS.match_won.views
    await t.feed(views.slice(0, -1))
    const back = vi.spyOn(t.stage, 'giveBack')
    await t.feed([views.at(-1)!])
    expect(back).toHaveBeenCalledWith(placeOfSeat(t.scene.world, 0), 1800)
    expect(t.balances).toEqual([[0, 1800], [1800, 2000]])
  })

  it('a fold that leaves two all-in hands to a showdown is a fold, with no chips put in', async () => {
    // knockout_doubled: seat 2 is all-in, I call, seat 1 folds; the two all-in hands are shown
    const t = makeTable()
    const views = SCENARIOS.knockout_doubled.views
    await t.feed(views.slice(0, -1))
    const act = vi.spyOn(t.stage, 'act')
    await t.feed([views.at(-1)!])
    const last = act.mock.calls.at(0)!
    expect(last[0]).toBe(placeOfSeat(t.scene.world, 1))
    expect(last[1]).toMatchObject({ kind: 'fold', put: 0 })
  })

  it('the board runs out card by card after an all-in', async () => {
    const t = makeTable()
    const views = SCENARIOS.all_in_runout.views
    await t.feed(views.slice(0, 3))
    const runout = vi.spyOn(t.stage, 'runout')
    await t.feed([views[3]!])
    const last = views[3]!.last_hand!
    expect(runout).toHaveBeenCalledWith([
      { codes: last.board.slice(0, 3), start: 0 }, { codes: last.board.slice(3, 4), start: 3 }, { codes: last.board.slice(4, 5), start: 4 },
    ], false)
  })

  it('played chaos cards land in the fan beside the pot, the fourth on the third', async () => {
    const t = makeTable()
    await t.feed(SCENARIOS.wild_on_the_flop.views)
    const w = t.scene.world
    ;[0, 1].forEach((k) => {
      const c = t.stage.card(`x${k}`)
      expect(c.vis).toBe(true)
      expect(c.p[0]).toBeCloseTo(activePose(w, k).p[0], 6)
      expect(c.p[2]).toBeCloseTo(activePose(w, k).p[2], 6)
    })
    const third = activePose(w, 2), fourth = activePose(w, 3)
    expect([fourth.p[0], fourth.p[2]]).toEqual([third.p[0], third.p[2]])
    expect(fourth.p[1]).toBeGreaterThan(third.p[1])
  })

  it('my Coringa burns in mint; another\'s flashes and its plate names the card', async () => {
    const t = makeTable()
    const scenario = SCENARIOS.wild_on_the_flop
    const reveal = vi.spyOn(t.stage, 'plateSay')
    await t.feed(scenario.views)
    const last = scenario.views.at(-1)!
    const mine = last.seats[scenario.seat!]!.wild!
    expect(t.stage.card(`b${last.board.indexOf(mine)}`).burn).toBe(1)
    const theirs = last.seats[0]!.wild!
    expect(reveal).toHaveBeenCalledWith(placeOfSeat(t.scene.world, 0), `wild ${theirs}`, true, 0.4)
    expect(t.stage.card(`b${last.board.indexOf(theirs)}`).burn).toBe(0)
  })

  it('a bot\'s Coringa stays on its plate for the hand, under its next words', async () => {
    const t = makeTable()
    const views = SCENARIOS.wild_on_the_flop.views // A Rocha (seat 0) makes the 7♠ its wild at view 6, then checks
    const plate = () => t.scene.renderer.plates.get(placeOfSeat(t.scene.world, 0))!.sub
    await t.feed(views.slice(0, 8))
    expect(plate()).toBe('wild 7S')
    await t.feed(views.slice(8)) // the turn comes: still this hand
    expect(plate()).toBe('wild 7S')
  })

  it('a bot\'s Coringa is on its plate when the table opens mid-hand (a reload, a reconnection)', async () => {
    const t = makeTable()
    await t.feed([SCENARIOS.wild_on_the_flop.views[6]!])
    expect(t.scene.renderer.plates.get(placeOfSeat(t.scene.world, 0))!.sub).toBe('wild 7S')
  })

  it('on the phone the flop, the turn, the river and an all-in\'s run-out fly and land at the board\'s size', async () => {
    const t = makeTable({ phone: true })
    const w = t.scene.world
    // every flight of a board card onto the felt, with the size it flies at (not only the one its turn ends at)
    const flights: number[] = []
    const move = t.stage.moveCard.bind(t.stage)
    t.stage.moveCard = (c, pose, o) => {
      const onBoard = [0, 1, 2, 3, 4].some((k) => Math.hypot(pose.p[0] - w.fixed.board(k)[0], pose.p[2] - w.fixed.board(k)[1]) < 0.3)
      if (c.key.startsWith('b') && onBoard && pose.p[1] < 0.03) flights.push(pose.s) // on the felt (a win lifts its cards above it)
      return move(c, pose, o)
    }
    const board = () => [...w.cards.values()].filter((c) => c.key.startsWith('b') && c.vis)
    await t.feed(SCENARIOS.six_seats.views.slice(0, 22)) // to the river
    expect(w.fixed.boardS).toBeGreaterThan(1)
    expect(board().map((c) => c.s)).toEqual(Array(5).fill(w.fixed.boardS))
    // the run-out ends with the hand: its cards are looked at as it finishes
    const seen: number[][] = []
    const runout = t.stage.runout.bind(t.stage)
    t.stage.runout = async (...a) => { await runout(...a); seen.push(board().map((c) => c.s)) }
    await t.feed(SCENARIOS.all_in_runout.views)
    expect(seen).toEqual([Array(5).fill(w.fixed.boardS)])
    expect(flights.length).toBeGreaterThan(10)
    expect(flights.filter((s) => s !== w.fixed.boardS)).toEqual([])
  })

  it('the options of my choice breathe in mint on the table until it closes', async () => {
    const t = makeTable()
    await t.feed([SCENARIOS.spy_multiway.views[0]!]) // I (seat 1) choose whom to spy: seats 0 and 2
    const options = ['s0:0', 's0:1', 's2:0', 's2:1']
    t.ctl.glow(options)
    gsap.updateRoot(gsap.globalTimeline.time() + 0.3)
    for (const k of options) expect(t.stage.card(k).mint, k).toBeGreaterThan(0.2)
    expect(t.stage.card('s1:0').mint).toBe(0)
    // each option also casts a mint light on the felt under it (light on matter, not a frame around it)
    const w = t.scene.world
    const under = (k: string) => w.marks.filter((m) => m.kind === 2 && Math.hypot(m.x - t.stage.card(k).p[0], m.z - t.stage.card(k).p[2]) < 0.05)
    for (const k of options) expect(under(k), k).toHaveLength(1)
    // the light is as wide as its card
    for (const k of options) expect(under(k)[0]!.r, k).toBeCloseTo(0.55 * t.stage.card(k).s, 6)
    t.ctl.glow([])
    gsap.updateRoot(gsap.globalTimeline.time() + 0.3)
    for (const k of options) expect(t.stage.card(k).mint, k).toBe(0)
    for (const k of options) expect(under(k), k).toHaveLength(0)
  })

  it('under reduced motion the options of my choice hold a steady mint', async () => {
    const t = makeTable({ reduced: true })
    await t.feed([SCENARIOS.wild_on_the_flop.views[3]!])
    t.ctl.glow(['b0'])
    expect(t.stage.card('b0').mint).toBeGreaterThan(0.2)
    expect(gsap.isTweening(t.stage.card('b0'))).toBe(false)
  })

  it('the spied card slides beside its partner and opens only for the spy', async () => {
    for (const [name, spy] of [['spy_multiway', true], ['spy_multiway_bystander', false]] as [ScenarioName, boolean][]) {
      const t = makeTable()
      const views = SCENARIOS[name].views
      await t.feed(views.slice(0, 2)) // the Espiã is played
      const target = views[1]!.spies[0]!.target
      const cards = [0, 1].map((k) => t.stage.card(`s${target}:${k}`))
      if (spy) {
        const spied = views[1]!.you!.spied!
        expect(cards[spied.index]!.code).toBe(spied.card)
        expect(faceUp(cards[spied.index]!.q)).toBe(true)
        expect(faceUp(cards[1 - spied.index]!.q)).toBe(false)
      } else expect(cards.every((c) => c.code === null && !faceUp(c.q))).toBe(true)
      // the two lie apart, never one on the other
      expect(Math.abs(cards[0]!.p[0] - cards[1]!.p[0])).toBeGreaterThan(0.62)
    }
  })

  it('Três cartas deals the third card while the two make room', async () => {
    const t = makeTable()
    const views = SCENARIOS.three_cards_mine.views
    const extra = vi.spyOn(t.stage, 'moveCard')
    await t.feed(views.slice(0, 2))
    const me = views[1]!.you!
    const cards = [0, 1, 2].map((k) => t.stage.card(`s${me.seat}:${k}`))
    expect(cards.map((c) => c.code)).toEqual(me.hole)
    expect(new Set(cards.map((c) => c.p[0].toFixed(3))).size).toBe(3)
    expect(extra.mock.calls.filter(([c]) => c.key.startsWith(`s${me.seat}:`)).length).toBeGreaterThanOrEqual(3)
  })

  it('Mão invertida turns the board over and the lamp lights from below', async () => {
    const t = makeTable()
    const views = SCENARIOS.inverted_hand.views
    const moves = vi.spyOn(t.stage, 'moveCard')
    await t.feed(views.slice(0, 5)) // played, then the flop
    const w = t.scene.world
    expect(w.fx.up).toBeGreaterThan(0.5)
    for (let k = 0; k < 3; k++) expect(Q.rot(t.stage.card(`b${k}`).q, [1, 0, 0])[0]).toBeLessThan(0)
    // the flop's cards turned end over end as they opened
    for (let k = 0; k < 3; k++) expect(moves.mock.calls.some(([c, , o]) => c.key === `b${k}` && o?.spin === Math.PI * 2)).toBe(true)
  })

  it('nothing touches anything at the end of each step of every scenario', async () => {
    for (const [name, scenario] of paintedScenarios()) {
      for (const phone of [false, true]) {
        const t = makeTable({ phone })
        await t.feed(scenario.views, (i) => {
          expect(touching(footprints(t.scene.world, t.scene.renderer.camera.scale)), `${name} ${phone ? 'phone' : 'desktop'} view ${i}`).toEqual([])
        })
        t.ctl.dispose()
      }
    }
  })

  it('reduced motion: no shake, zoom or flying chips, and the table still ends equal to the view', async () => {
    const t = makeTable({ reduced: true })
    const views = SCENARIOS.six_seats.views
    for (const v of views) {
      t.ctl.apply(v, {})
      await idle(t)
      const w = t.scene.world
      expect(w.fx.trauma).toBe(0)
      expect(w.fx.zoom).toBe(0)
      expect(w.flyers).toEqual([])
      expect(tableOf(t.scene)).toEqual(expected(v))
    }
  })

  it('while paused the hourglass and every timeline stand still', async () => {
    const t = makeTable()
    const views = SCENARIOS.six_seats.views
    t.ctl.apply(views[0]!, {}) // placed at once: the hourglass runs at seat 5
    await flush()
    t.ctl.setPaused(1)
    const act = vi.spyOn(t.stage, 'act')
    t.ctl.apply(views[1]!, {})
    await flush()
    expect(t.ctl.view).toBe(views[0]) // nothing told while paused
    expect(act).not.toHaveBeenCalled()
    const sand = gsap.getTweensOf(t.scene.world.hg)
    expect(sand.length).toBeGreaterThan(0)
    expect(sand.every((tw) => tw.paused() || tw.parent?.paused())).toBe(true)
    t.ctl.setPaused(null)
    await t.settle()
    expect(t.ctl.view).toBe(views[1])
  })

  it('tells the HUD each view it has put on the table, and my result only once the hand is shown', async () => {
    const told: number[] = [], results: (string | null)[] = []
    const t = makeTable({ told: (v) => told.push(v.history.length), onResult: (r) => results.push(r) })
    const views = SCENARIOS.showdown_pair.views
    await t.feed(views.slice(0, -1))
    expect(told).toEqual(views.slice(0, -1).map((v) => v.history.length))
    expect(results).toEqual([]) // never my hand before the showdown
    await t.feed([views.at(-1)!])
    expect(results).toEqual(['pair', null]) // the result, then the next hand's deal clears it
    expect(told.at(-1)).toBe(views.at(-1)!.history.length)
  })

  it('a win and chips coming back are told apart on my balance', async () => {
    const kinds: string[] = []
    const t = makeTable({ onBalance: (_a, _b, _ms, kind) => kinds.push(kind) })
    const views = SCENARIOS.match_won.views // my uncalled 1800 come back, then I win the pot of 200
    await t.feed(views)
    expect(kinds).toEqual(['back', 'win'])
  })
})
