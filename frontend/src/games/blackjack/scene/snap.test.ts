import { describe, expect, it } from 'vitest'
import { REFERENCE_SIZES } from './layout'
import { expected, hand, makeScene, NAMES, SCENARIOS, type ScenarioName, tableOf, tableView, WORDS } from './harness'
import { HOUSE_RULES, NO_MARKS, printLines } from './print'
import { rulesOf } from './model'

const names = Object.keys(SCENARIOS) as ScenarioName[]

describe('a table that matches a view', () => {
  it.each(names)('%s: every view snaps to exactly what it says', (name) => {
    const sc = SCENARIOS[name]
    const scene = makeScene()
    sc.views.forEach((view, i) => {
      scene.snap(view, sc.seat, NAMES)
      expect(tableOf(scene), `${name} view ${i}`).toEqual(expected(view, sc.seat))
    })
  })

  it('the cards drawn equal the view\'s, face up or down as the view says', () => {
    const sc = SCENARIOS.peek_no_natural
    const view = sc.views.find((v) => v.phase === 'playing' && v.dealer.hidden === 1)!
    const scene = makeScene()
    scene.snap(view, sc.seat, NAMES)
    const t = tableOf(scene)
    // the hole card is face down while dealer.hidden is 1
    expect(t.dealer).toEqual([...view.dealer.cards, null])
    for (const s of view.seats) expect(t.seats[s.seat]!.hands).toEqual(s.hands.map((h) => h.cards))
  })

  it('the plates say the view\'s totals', () => {
    const sc = SCENARIOS.others_hit_double_bust_split
    const scene = makeScene()
    const seen = new Set<string>()
    for (const view of sc.views) {
      scene.snap(view, sc.seat, NAMES)
      const t = tableOf(scene)
      for (const s of view.seats) {
        if (s.seat === sc.seat) continue
        const sub = t.seats[s.seat]!.plate
        if (s.hands.length === 2) { expect(sub).toBe(`hands ${s.hands.map((h) => h.total).join(' ')}`); seen.add('split') }
        else if (s.hands[0]?.busted) { expect(sub).toBe(`bust ${s.hands[0].total}`); seen.add('bust') }
        else if (s.hands[0]) { expect(sub.startsWith(`${s.hands[0].total}`)).toBe(true); seen.add('total') }
      }
      if (view.dealer.cards.length) expect(t.dealerPlate).toBe(String(view.dealer.total))
    }
    expect([...seen].sort()).toEqual(['bust', 'split', 'total'])
  })

  it('a soft hand reads its two totals, and a hand on the target only one', () => {
    const scene = makeScene()
    const view = tableView({ me: 2, hands: { 0: [hand(['AS', '7D'], 18, { soft: true })], 1: [hand(['AS', 'KD'], 21, { soft: true })], 3: [hand(['AS', '7D', 'KC'], 18)] }, dealer: ['KS'], hidden: 1 })
    scene.snap(view, 2, NAMES)
    const t = tableOf(scene)
    expect(t.seats[0]!.plate).toBe('18/8 · 1.000')
    expect(t.seats[1]!.plate).toBe('21 · 1.000')
    expect(t.seats[3]!.plate).toBe('18 · 1.000')
    expect(t).toEqual(expected(view, 2))
  })

  it('a seat that stood on five cards under the rule says "5 cartas" and its total on its tag', () => {
    const scene = makeScene()
    const five = hand(['2S', '3D', '4H', '2C', '5D'], 16, { stood: true, five_card: true })
    const view = tableView({ me: 2, hands: { 0: [five], 1: [hand(['TS', '6D'], 16, { stood: true })] }, dealer: ['KS'], hidden: 1 })
    scene.snap(view, 2, NAMES)
    const t = tableOf(scene)
    expect(t.seats[0]!.plate).toBe('five 16')
    expect(t.seats[1]!.plate).toBe('16 · 1.000')
    expect(t).toEqual(expected(view, 2))
  })

  it('the cursed card is scorched at cursed_at', () => {
    const sc = SCENARIOS.cursed_to_me
    const view = sc.views.find((v) => v.seats.some((s) => s.hands.some((h) => h.cursed_at !== null)))!
    const scene = makeScene()
    scene.snap(view, sc.seat, NAMES)
    const me = view.seats[sc.seat!]!
    expect(tableOf(scene).seats[sc.seat!]!.scorched).toEqual(me.hands.flatMap((h, hi) => (h.cursed_at === null ? [] : [`${hi}:${h.cursed_at}`])))
    // and nothing else on the table is
    expect(tableOf(scene).seats.filter((s) => s.scorched.length)).toHaveLength(1)
  })

  it('the print matches printLines of the view', () => {
    const scene = makeScene()
    for (const name of ['moving_19', 'moving_25', 'drunk_18', 'drunk_15', 'two_active_one_queued', 'events_off'] as const) {
      const sc = SCENARIOS[name]
      let changed = 0
      for (const view of sc.views) {
        scene.snap(view, sc.seat, NAMES)
        const drunk = view.events.active.find((e) => e.id === 'blackjack.drunk_dealer')?.params.variant as 'hit_to_18' | 'stand_on_15' | undefined
        const lines = printLines(view.target, view.dealer_threshold, drunk ?? null, rulesOf(view, 0), WORDS.print)
        expect(tableOf(scene).print).toEqual(lines)
        if (lines.some((l) => l.text && l.ink === 'mint')) changed++
      }
      expect(changed > 0, name).toBe(name !== 'events_off')
    }
    // a snap swaps the print, it never burns
    expect(scene.renderer.prints.every((p) => !p.burn)).toBe(true)
  })

  it("my circle's marks repaint the print: a dot lit swaps it, a new small circle and a new rule burn in", () => {
    const sc = SCENARIOS.hit_stand_win
    const scene = makeScene()
    scene.snap(sc.views[0]!, sc.seat, NAMES)
    const lines = scene.print!.lines, R = scene.renderer
    const free = { ...HOUSE_RULES, freeSplit: true, five: true }
    const last = () => R.prints.at(-1)!.burn
    expect(scene.setPrint(lines, true, free, { ...NO_MARKS, extraHands: 0, fiveLit: 2 })).toBe(true)
    expect(last()).toBe(true) // a rule printed anew
    expect(scene.setPrint(lines, true, free, { ...NO_MARKS, extraHands: 0, fiveLit: 3 })).toBe(true)
    expect(last()).toBe(false) // a dot lit
    expect(scene.setPrint(lines, true, free, { ...NO_MARKS, extraHands: 1, fiveLit: 3 })).toBe(true)
    expect(last()).toBe(true) // a new small circle
    expect(scene.setPrint(lines, true, free, { ...NO_MARKS, extraHands: 1, fiveLit: 3 })).toBe(false) // nothing changed
    expect(scene.setPrint(lines, false, free, { ...NO_MARKS, extraHands: 2, fiveLit: 3 })).toBe(true)
    expect(last()).toBe(false) // a snap never burns
  })

  it('the print is painted again only when its lines or the table\'s size change', () => {
    const sc = SCENARIOS.hit_stand_win
    const scene = makeScene()
    for (const view of sc.views) scene.snap(view, sc.seat, NAMES)
    expect(scene.renderer.prints).toHaveLength(1)
    scene.resize(412, 915, 3)
    expect(scene.renderer.prints).toHaveLength(2)
  })

  it('draws from straight above, at every reference size and seat count', () => {
    for (const [w, h] of REFERENCE_SIZES) {
      for (const name of ['two_seats', 'four_seats', 'hit_stand_win'] as const) {
        const sc = SCENARIOS[name]
        const scene = makeScene({ size: [w, h] })
        const view = sc.views.find((v) => v.phase === 'playing')!
        scene.snap(view, sc.seat, NAMES)
        expect(scene.renderer.topDown).toBe(true)
        expect(scene.renderer.camera.elev).toBe(90)
        expect(tableOf(scene)).toEqual(expected(view, sc.seat))
        scene.renderer.keepFrames = true
        scene.frame(1 / 60)
        const f = scene.renderer.frames.at(-1)!
        // every card of the view is in the frame
        const cards = f.draws.filter((d) => d.mesh === 'card').reduce((n, d) => n + d.items.length, 0)
        expect(cards).toBe(view.dealer.cards.length + view.dealer.hidden + view.seats.reduce((n, s) => n + s.hands.reduce((m, x) => m + x.cards.length, 0), 0))
      }
    }
  })

  it('a spectator sees seat 0 at the foot, and no tray', () => {
    const sc = SCENARIOS.hit_stand_win
    const scene = makeScene()
    const view = { ...sc.views[0]!, you: null }
    scene.snap(view, null, NAMES)
    expect(tableOf(scene)).toEqual(expected(view, null))
    expect(tableOf(scene).tray).toEqual([])
  })

  it('says where the things I touch are on the screen', () => {
    const sc = SCENARIOS.hit_stand_win
    const scene = makeScene({ size: [390, 633] })
    scene.snap(sc.views[0]!, sc.seat, NAMES)
    const tray = [5, 25, 100, 500].map((den) => scene.screenRect({ kind: 'tray', den: den as 5 })!)
    for (const r of tray) { expect(r.width).toBeGreaterThanOrEqual(44); expect(r.height).toBeGreaterThanOrEqual(44); expect(r.bottom).toBeLessThanOrEqual(633) }
    expect(tray.map((r) => r.x)).toEqual([...tray.map((r) => r.x)].sort((a, b) => a - b))
    const circle = scene.screenRect({ kind: 'circle' })!
    expect(circle.width).toBeGreaterThanOrEqual(44)
    expect(scene.screenRect({ kind: 'myCards', hand: 0 })).toBeNull()
    const playing = sc.views.find((v) => v.phase === 'playing')!
    scene.snap(playing, sc.seat, NAMES)
    const mine = scene.screenRect({ kind: 'myCards', hand: 0 })!
    expect(mine.width).toBeGreaterThan(60)
    expect(mine.top).toBeGreaterThan(633 / 2)
    expect(scene.screenRect({ kind: 'tray', den: 5 })).toBeNull()
    expect(scene.screenRect({ kind: 'chaos', index: 0 })).toBeNull()
    const hand = SCENARIOS.draft_won_fourth_card
    const withCards = hand.views.find((v) => v.phase === 'betting' && (v.you?.chaos_hand.length ?? 0) > 0)!
    scene.snap(withCards, hand.seat, NAMES)
    expect(scene.screenRect({ kind: 'chaos', index: 0 })!.width).toBeGreaterThanOrEqual(44)
  })
})
