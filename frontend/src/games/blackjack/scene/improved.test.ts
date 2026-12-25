import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BlackjackView } from '../../../net/protocol'
import { cardCell } from '../../kit/render/art'
import { touching } from '../../kit/scene/fit'
import { footprints } from './fit'
import { makeTable, SCENARIOS, type ScenarioName, tableOf } from './harness'
import { readInPlay } from './hand'
import { REFERENCE_SIZES } from './layout'
import { CHAOS_IDS, EVENT } from './model'
import { chaosKey, faceDown, NEXT_KEY, READ_KEY, STAKE_KEY } from './place'
import { whyNot } from './why'

// A run's improved cards ("+") as the 21's table tells them, over the server's own views. That every view of
// every scenario ends with the table equal to it, staged, still or skipped, and that nothing touches anything,
// is in plays.test.

beforeEach(() => { vi.useFakeTimers(); gsap.ticker.remove(gsap.updateRoot) })
afterEach(() => {
  gsap.globalTimeline.clear()
  gsap.ticker.add(gsap.updateRoot)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const cell = (id: string) => cardCell(id, CHAOS_IDS)
const views = (name: ScenarioName) => SCENARIOS[name].views
/** The view the card is played in. */
const playAt = (name: ScenarioName) => SCENARIOS[name].steps.findIndex((s) => s.includes('play_card'))
/** A table fed up to view `to` (not included), its traces cleared. */
async function fed(name: ScenarioName, to: number, o: Parameters<typeof makeTable>[0] = {}) {
  const t = makeTable({ seat: SCENARIOS[name].seat, ...o })
  await t.feed(views(name).slice(0, to))
  t.beats.length = 0
  t.ladderLog.length = 0
  return t
}
/** The cartouche's messages while view `i` is told. */
async function messages(name: ScenarioName, i: number) {
  const t = await fed(name, i)
  t.cartouches.length = 0
  await t.feed([views(name)[i]!])
  return [...new Set(t.cartouches.flatMap((c) => (c.message === null ? [] : [c.message])))]
}

describe("a run's improved cards on the 21's felt", () => {
  it('wear their own face and back in my hand, in flight, and read from the table', async () => {
    const t = await fed('plus_gala_mine', 1), mine = t.scene.world.cards.get(chaosKey(0))!
    expect([mine.cell, mine.back]).toEqual([cell(`${EVENT.gala}+`), cardCell('chaosBack+')])
    // another's card in flight
    const at = playAt('plus_joker_rival'), rival = await fed('plus_joker_rival', at)
    rival.ctl.apply(views('plus_joker_rival')[at]!, {})
    await rival.tick(0.6)
    const fly = [...rival.scene.world.cards.values()].find((c) => c.key.startsWith('fly:'))!
    expect([fly.cell, fly.back]).toEqual([cell(`${EVENT.joker}+`), cardCell('chaosBack+')])
    await rival.playAll()
    // one in play, read
    readInPlay(rival.stage, `${EVENT.joker}+`)
    expect(rival.scene.world.cards.get(READ_KEY)!.back).toBe(cardCell('chaosBack+'))
    // a card as it came keeps the back it had
    const plain = makeTable({ seat: 2 })
    await plain.feed(SCENARIOS.gala_win.views.slice(0, 1))
    expect([...plain.scene.world.cards.values()].filter((c) => c.key.startsWith('x') || c.key === STAKE_KEY).map((c) => c.back)).toEqual([cardCell('chaosBack')])
  })

  it("say so wherever another's card is named: their tag, the cartouche and the figure they keep", async () => {
    const at = playAt('plus_joker_rival'), t = await fed('plus_joker_rival', at)
    t.ctl.apply(views('plus_joker_rival')[at]!, {})
    await t.tick(0.3)
    expect(t.beats[0]).toMatchObject({ step: 'say', text: 's1:plays blackjack.joker+' })
    await t.playAll()
    expect(tableOf(t.scene).seats[1]!.marks).toEqual([`${EVENT.joker}+`])
    expect(t.live.filter((l) => l.includes('"played"'))).toEqual([JSON.stringify({ kind: 'played', id: `${EVENT.joker}+`, seat: 1 })])
    expect(await messages('plus_joker_rival', at)).toEqual([`A Rocha plays ${EVENT.joker}+`, `does ${EVENT.joker}+`])
  })

  it('Curinga+: the figure stays until the second joker is out', async () => {
    const seen: string[][] = [], t = makeTable({ seat: 0 })
    await t.feed(views('plus_joker_rival'), () => seen.push(tableOf(t.scene).seats[1]!.marks))
    const at = playAt('plus_joker_rival')
    expect(seen.slice(at, at + 2)).toEqual([[`${EVENT.joker}+`], [`${EVENT.joker}+`]])
    expect(seen.slice(at + 2).flat()).toEqual([])
  })
})

describe('Carta virada+: the next card of the shoe', () => {
  const name = 'plus_faceup_mine', at = playAt(name)
  const next = (t: Awaited<ReturnType<typeof fed>>) => t.scene.world.cards.get(NEXT_KEY)

  it('lies on the shoe behind frosted glass, for my eyes only, until it is drawn', async () => {
    const t = await fed(name, at)
    expect(next(t)).toBeUndefined()
    await t.feed([views(name)[at]!])
    const card = next(t)!, shoe = t.scene.layout!.shoe
    expect(card.code).toBe(views(name)[at]!.you!.next_card)
    expect([faceDown(card.q), card.burn, card.vis]).toEqual([true, 1, true])
    // over the shoe's lip, whose rim would cut its number
    expect(card.p[1]).toBeGreaterThan(0.3)
    // it covers part of the shoe and leaves its back in sight
    const off = Math.hypot(card.p[0] - shoe[0], card.p[2] - shoe[1])
    expect(off).toBeGreaterThan(0.2)
    expect(off).toBeLessThan(0.7)
    await t.feed([views(name)[at + 1]!])
    expect(next(t)).toBeUndefined()
  })

  it('is the very card that flies to my hand: it leaves from where it lay', async () => {
    const t = await fed(name, at + 1)
    const from = [...next(t)!.p], real = t.stage.moveCard.bind(t.stage), starts: { key: string; p: number[] }[] = []
    vi.spyOn(t.stage, 'moveCard').mockImplementation((c, to, o) => { starts.push({ key: c.key, p: [...c.p] }); return real(c, to, o) })
    t.ctl.apply(views(name)[at + 1]!, {})
    await t.tick(0.02)
    expect(starts.find((s) => s.key === 's0:0:2')).toEqual({ key: 's0:0:2', p: from })
    expect(next(t)).toBeUndefined()
    await t.playAll()
  })

  it("a joker, from no shoe, leaves it there", async () => {
    // the same table, with a Curinga due: the joker comes and the shoe's next card is still the next
    const base = views(name)[at]!, joker: BlackjackView = structuredClone(base)
    Object.assign(joker.seats[0]!.hands[0]!, { cards: [...base.seats[0]!.hands[0]!.cards, '**'], total: 21, joker_values: [8] })
    const t = await fed(name, at + 1)
    await t.feed([joker])
    expect(next(t)?.code).toBe(base.you!.next_card)
  })

  it('shows nothing under the plain card, nor under another\'s', async () => {
    for (const n of ['faceup_mine', 'plus_faceup_rival'] as const) {
      const t = makeTable({ seat: SCENARIOS[n].seat })
      await t.feed(views(n), (i) => { expect(next(t), `${n} view ${i}`).toBeUndefined() })
    }
  })

  it('goes with the round when nobody drew it', async () => {
    const t = await fed(name, at + 1), end: BlackjackView = structuredClone(views(name).at(-1)!)
    Object.assign(end.last_round!.seats[0]!.hands[0]!, { cards: views(name)[at]!.seats[0]!.hands[0]!.cards })
    end.last_round!.dealer.cards = end.last_round!.dealer.cards.slice(0, 2)
    await t.feed([end])
    expect(next(t)).toBeUndefined()
  })

  it('touches nothing, with the drunk dealer\'s glass beside the shoe, at every size', async () => {
    const view: BlackjackView = structuredClone(views(name)[at]!)
    view.events.active = [{ id: EVENT.drunk, params: { variant: 'hit_to_18', threshold: 18 }, owner: 1, remaining: 1 }]
    for (const size of REFERENCE_SIZES) {
      const t = makeTable({ seat: 0, size })
      await t.feed([view])
      expect(next(t)).toBeDefined()
      expect(touching(footprints(t.scene)), size.join('x')).toEqual([])
    }
  })
})

describe('the round paid by improved cards', () => {
  const log = (t: Awaited<ReturnType<typeof fed>>) => t.ladderLog.map((b) => (b.text ? `${b.step}:${b.text}` : b.step))

  it('Rodada de gala+ pays in three stacks', async () => {
    const end = views('plus_gala_mine').length - 1, t = await fed('plus_gala_mine', end)
    await t.feed(views('plus_gala_mine').slice(end))
    expect(log(t).filter((s) => /^(pay|galaPay|collect)/.test(s))).toEqual(['pay:50', 'galaPay:50', 'galaPay:50', 'collect:200'])
    expect(t.balances.at(-1)![1]).toBe(1150)
  })

  it("Carta amaldiçoada+: my extra bet comes after my hands, on its own", async () => {
    const end = views('plus_curse_mine').length - 1, t = await fed('plus_curse_mine', end)
    await t.feed(views('plus_curse_mine').slice(end))
    const steps = log(t)
    expect(steps.filter((s) => /^(pay|collect|bonus|gain)/.test(s))).toEqual(['pay:50', 'collect:100', 'bonus:50', 'gain:50'])
    expect(t.balances).toEqual([[950, 1050], [1050, 1100]])
    expect(t.cartouches.map((c) => c.message)).toContain('bonus me 50')
  })

  it("another's extra bet is its own line on their tag, and a loss it covers is still a loss", async () => {
    const end = views('plus_curse_rival').length - 1
    const say = async (view: BlackjackView) => {
      const t = await fed('plus_curse_rival', end), plate = vi.spyOn(t.stage, 'plateSay')
      t.live.length = 0
      await t.feed([view])
      return { plate: plate.mock.calls.filter(([place]) => place === 1).map(([, text]) => text), live: t.live.filter((l) => l.includes('"result"') && l.includes('"seat":1')), t }
    }
    const won = await say(views('plus_curse_rival')[end]!)
    expect(won.plate.slice(-2)).toEqual(['+50 · 1.050', '+50 · 1.100'])
    expect(won.t.cartouches.map((c) => c.message)).toContain('bonus A Rocha 50')
    const lost: BlackjackView = structuredClone(views('plus_curse_rival')[end]!), seat = lost.last_round!.seats[1]!
    Object.assign(seat, { delta: 0 })
    Object.assign(seat.hands[0]!, { outcome: 'lose', delta: -50 })
    lost.seats[1]!.chips = 1000
    const said = await say(lost)
    expect(said.plate.slice(-2)).toEqual(['-50 · 950', '+50 · 1.000'])
    expect(said.live).toEqual([JSON.stringify({ kind: 'result', seat: 1, delta: -50, blackjack: false })])
  })

  it('Seguro+: the first use says the hand is still insured, the second that it is not', async () => {
    const at = playAt('plus_insurance_mine')
    expect((await messages('plus_insurance_mine', at)).at(-1)).toBe('insured again')
    expect((await messages('plus_insurance_mine', at + 2)).at(-1)).toBe('insured')
    expect((await messages('insurance_bust', playAt('insurance_bust'))).at(-1)).toBe('insured')
  })
})

describe('why an improved card cannot be played now', () => {
  it('Bandeira branca+: after hitting it can, on a hand from a split it cannot', () => {
    const view: BlackjackView = structuredClone(views('plus_flag_mine')[playAt('plus_flag_mine') - 1]!)
    expect(view.seats[0]!.hands[0]!.cards).toHaveLength(3)
    expect(whyNot(view, 0)).toBeNull()
    view.you!.playable_cards = []
    view.seats[0]!.hands.push(structuredClone(view.seats[0]!.hands[0]!))
    expect(whyNot(view, 0)).toBe('split')
    // as the plain one's, whatever its cards
    view.you!.chaos_hand = [EVENT.flag]
    expect(whyNot(view, 0)).toBe('split')
  })
})
