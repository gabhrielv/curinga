import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BlackjackPlayView, BlackjackView } from '../../../net/protocol'
import { touching } from '../../kit/scene/fit'
import type { CardObj } from '../../kit/scene/world'
import { footprints } from './fit'
import { expected, hand, makeTable, NAMES, OWN_SCENARIOS, type OwnScenarioName, type Table, tableOf, tableView } from './harness'
import { STAGE_W } from './hand'
import { CARD_W, PX, REFERENCE_SIZES } from './layout'
import { EVENT } from './model'
import { chaosKey, dealerKey, faceDown, handKey, pickPose } from './place'
import { newPlays } from './plays'

beforeEach(() => { vi.useFakeTimers(); gsap.ticker.remove(gsap.updateRoot) })
afterEach(() => {
  gsap.globalTimeline.clear()
  gsap.globalTimeline.timeScale(1)
  gsap.ticker.add(gsap.updateRoot)
  vi.useRealTimers()
})

const names = Object.keys(OWN_SCENARIOS) as OwnScenarioName[]
const idle = async (t: Table) => { for (let i = 0; i < 2000 && t.ctl.busy; i++) await Promise.resolve() }
const own = (name: OwnScenarioName, o: Parameters<typeof makeTable>[0] = {}) => {
  const sc = OWN_SCENARIOS[name]
  return { sc, views: sc.views, t: makeTable({ seat: sc.seat, ...o }) }
}
/** A scenario told up to the view before `i`, its trace cleared: view `i` is the one under test. */
const before = async (name: OwnScenarioName, i: number, o: Parameters<typeof makeTable>[0] = {}) => {
  const s = own(name, o)
  await s.t.feed(s.views.slice(0, i))
  s.t.beats.length = 0
  return s
}
/** The view a play_card step gives. */
const playAt = (name: OwnScenarioName) => OWN_SCENARIOS[name].steps.findIndex((s) => s.includes('play_card'))
const steps = (t: Table) => t.beats.map((b) => (b.text ? `${b.step}:${b.text}` : b.step))
const flying = (t: Table): CardObj | undefined => [...t.scene.world.cards.values()].find((c) => c.key.startsWith('fly:'))

describe('the cards played, on the table', () => {
  it('every scenario ends each view with the table equal to it', async () => {
    for (const name of names) {
      const { sc, t, views } = own(name)
      await t.feed(views, (i) => {
        expect(tableOf(t.scene), `${name} view ${i} (${sc.steps[i]})`).toEqual(expected(views[i]!, sc.seat))
      })
      expect(t.beats.filter((b) => b.step === 'error').map((b) => b.text), name).toEqual([])
      t.ctl.dispose()
    }
  })

  it('also with reduced motion, and when each staging is skipped half way', async () => {
    for (const name of names) {
      const still = own(name, { reduced: true })
      for (const [i, v] of still.views.entries()) {
        still.t.ctl.apply(v, {})
        await idle(still.t)
        expect(still.t.scene.world.flyers).toEqual([])
        expect(tableOf(still.t.scene), `${name} view ${i}, reduced`).toEqual(expected(v, still.sc.seat))
      }
      expect(still.t.beats.filter((b) => b.step === 'error'), name).toEqual([])
      still.t.ctl.dispose()

      const at = playAt(name)
      if (at < 0) continue
      const cut = await before(name, at)
      cut.t.ctl.apply(cut.views[at]!, {})
      await cut.t.tick(0.3)
      cut.t.stage.skip()
      await cut.t.playAll()
      expect(tableOf(cut.t.scene), `${name}, skipped`).toEqual(expected(cut.views[at]!, cut.sc.seat))
      expect(cut.t.beats.filter((b) => b.step === 'error'), name).toEqual([])
      cut.t.ctl.dispose()
    }
  }, 60_000)

  it('nothing touches anything once each view is told, at every reference size', async () => {
    for (const size of REFERENCE_SIZES) {
      for (const name of names) {
        const { t, views } = own(name, { size })
        await t.feed(views, (i) => { expect(touching(footprints(t.scene)), `${name} ${size.join('x')} view ${i}`).toEqual([]) })
        t.ctl.dispose()
      }
    }
  }, 60_000)
})

describe('newPlays', () => {
  const play = (id: string, owner: number): BlackjackPlayView => ({ id, owner, hand: 0, params: {}, upgraded: false })
  const view = (plays: BlackjackPlayView[], last: Partial<BlackjackView['last_round']> | null = null): BlackjackView =>
    ({ ...tableView({}), plays, last_round: last as BlackjackView['last_round'] })

  it('gives what was played since the view before', () => {
    const a = play(EVENT.gala, 0), b = play(EVENT.faceUp, 0)
    expect(newPlays(view([a]), view([a, b]))).toEqual([b])
    expect(newPlays(view([a]), view([a]))).toEqual([])
  })

  it('reads last_round when the play ended the round, whose view already opens the next one', () => {
    const a = play(EVENT.gala, 0), b = play(EVENT.flag, 1)
    expect(newPlays(view([a]), view([], { round: 3, plays: [a, b] }))).toEqual([b])
    // the round before the one in play is no news
    expect(newPlays(view([], { round: 2, plays: [a] }), view([b], { round: 2, plays: [a] }))).toEqual([b])
  })

  it('finds none in a match of the older rules', () => {
    expect(newPlays(tableView({}), tableView({}))).toEqual([])
  })
})

describe("another player's card", () => {
  it('says "Joga X" on its tag, rises to the stage, holds 1 s there and flies to the hand it is for', async () => {
    const at = playAt('gala_bot'), { t, views } = await before('gala_bot', at)
    t.ctl.apply(views[at]!, {})
    await t.tick(0.1)
    const card = flying(t)!
    expect(steps(t)[0]).toBe(`say:s1:plays ${EVENT.gala}`)
    expect(card.code).toBe(EVENT.gala)
    await t.tick(0.5)
    const pose = pickPose(t.scene.layout!), held = [...card.p]
    expect(card.p[0]).toBeCloseTo(pose.p[0], 2)
    expect(card.p[2]).toBeCloseTo(pose.p[2], 2)
    expect(faceDown(card.q)).toBe(false)
    await t.tick(0.85) // still there, 0.95 s after it stopped
    expect(card.p).toEqual(held)
    await t.tick(0.4)
    expect(card.p).not.toEqual(held)
    await t.tick(0.5)
    expect(flying(t)).toBeUndefined()
    await t.playAll()
    // its tag says its hand again
    expect(tableOf(t.scene).seats[1]!.plate).toBe(expected(views[at]!, 2).seats[1]!.plate)
    expect(t.live.filter((l) => l.includes('"played"'))).toEqual([JSON.stringify({ kind: 'played', id: EVENT.gala, seat: 1 })])
  })

  it('leaves a figure on their medallion until the round is swept, and none on mine', async () => {
    const { t, views } = own('gala_bot'), seen: string[][] = []
    await t.feed(views, () => seen.push(tableOf(t.scene).seats[1]!.marks))
    const at = playAt('gala_bot')
    expect(seen.slice(0, at).flat()).toEqual([])
    expect(seen.slice(at, -1).every((m) => m.join() === EVENT.gala)).toBe(true)
    expect(seen.at(-1)).toEqual([])
    const mine = own('gala_win')
    await mine.t.feed(mine.views.slice(0, playAt('gala_win') + 1))
    expect(tableOf(mine.t.scene).seats.map((s) => s.marks).flat()).toEqual([])
  })

  it('a joker leaves its figure only until the hand draws it; two cards leave the later figure and count the other', async () => {
    const five: BlackjackPlayView = { id: EVENT.five, owner: 3, hand: 0, params: {}, upgraded: false }, joker = { ...five, id: EVENT.joker }
    const base = (bia: ReturnType<typeof hand>, plays: BlackjackPlayView[]): BlackjackView => ({
      ...tableView({ dealer: ['TC'], hidden: 1, turn: { seat: 3, hand: 0 }, hands: Object.fromEntries([0, 1, 2, 4, 5].map((s) => [s, [hand(['TS', '9C'], 19, { stood: true })]])) }), plays,
      seats: tableView({ hands: Object.fromEntries([0, 1, 2, 3, 4, 5].map((s) => [s, [s === 3 ? bia : hand(['TS', '9C'], 19, { stood: s < 3 })]])) }).seats,
    })
    const t = makeTable({ seat: 2 })
    const views = [
      base(hand(['2S', '3D'], 5), []),
      base(hand(['2S', '3D'], 5, { five_pays: 1 }), [five]),
      base(hand(['2S', '3D'], 5, { five_pays: 1, jokers_due: 1 }), [five, joker]),
      base(hand(['2S', '3D', '**'], 16, { five_pays: 1, jokers_due: 0, joker_values: [11], soft: true }), [five, joker]),
    ]
    const seen: string[][] = []
    await t.feed(views, () => seen.push(tableOf(t.scene).seats[3]!.marks))
    expect(seen).toEqual([[], [EVENT.five], [EVENT.five, EVENT.joker], [EVENT.five]])
    expect(t.beats.filter((b) => b.step === 'error')).toEqual([])
    t.ctl.dispose()
  })

  it('Carta virada: the hole card stays an ordinary back the whole time', async () => {
    const at = playAt('faceup_bot'), { t, views } = await before('faceup_bot', at)
    t.ctl.apply(views[at]!, {})
    for (let k = 0; k < 40; k++) {
      await t.tick(0.1)
      const hole = t.scene.world.cards.get(dealerKey(1))!
      expect([hole.code, faceDown(hole.q), hole.burn, hole.mint]).toEqual([null, true, 0, 0])
    }
    await t.playAll()
    expect(tableOf(t.scene).seats[0]!.marks).toEqual([EVENT.faceUp])
    expect(tableOf(t.scene).objects.mirror).toBe(false)
  })

  it('a surrender says the play, then gives the hand up', async () => {
    const at = playAt('flag_bot'), { t, views } = await before('flag_bot', at)
    await t.feed([views[at]!])
    const order = steps(t)
    expect(order.indexOf(`say:s0:plays ${EVENT.flag}`)).toBeLessThan(order.indexOf('say:s0:rende'))
    expect(order.indexOf('say:s0:rende')).toBeLessThan(order.indexOf('surrender:s0'))
  })
})

describe('a card of mine', () => {
  it('leaves my cards for the hand it is for, with no stage', async () => {
    const at = playAt('gala_split_choice'), { t, views } = await before('gala_split_choice', at)
    const from = [...t.scene.world.cards.get(chaosKey(0))!.p]
    t.ctl.apply(views[at]!, {})
    await t.tick(0.05)
    const card = flying(t)!
    expect(Math.hypot(card.p[0] - from[0]!, card.p[2] - from[2]!)).toBeLessThan(0.4)
    await t.tick(0.42)
    // over the 18 that already stood, not over the hand in play
    const to = t.scene.world.cards.get(handKey(2, 0, 1))!.p
    expect(Math.hypot(card.p[0] - to[0], card.p[2] - to[2])).toBeLessThan(0.45)
    await t.playAll()
    expect(tableOf(t.scene).objects.coupe).toBe(true)
  })

  it('the gala rings the pile of its hand, the coupe stands by my circle, and both go with the round', async () => {
    const { t, views } = own('gala_split_choice'), at = playAt('gala_split_choice')
    await t.feed(views.slice(0, at + 1))
    expect(t.scene.model!.marks).toMatchObject({ gala: 0, hands: 2 })
    expect(t.scene.renderer.prints.at(-1)).toMatchObject({ burn: true })
    await t.feed(views.slice(at + 1))
    expect(tableOf(t.scene).objects.coupe).toBe(false)
    expect(t.scene.model!.marks.gala).toBeNull()
    // the hand under it pays in two stacks, the other in one
    expect(t.ladderLog.filter((b) => b.step === 'galaPay').map((b) => b.text)).toEqual(['50'])
  })

  it('Regra dos cinco lights a dot a card of its hand, then "5 cartas"', async () => {
    const { t, views } = own('five_win'), at = playAt('five_win'), lit: number[] = []
    await t.feed(views.slice(0, at + 4), (i) => { if (i >= at) lit.push(t.scene.model!.marks.fiveLit) })
    expect(lit).toEqual([2, 3, 4, 5])
    expect(steps(t).filter((s) => s.startsWith('five'))).toEqual(['five:5 cartas'])
  })

  it('Carta virada: the hole card frosts for my eyes only, and my mirror comes in', async () => {
    const at = playAt('faceup_mine'), { t, views } = await before('faceup_mine', at)
    await t.feed([views[at]!])
    const shown = tableOf(t.scene)
    expect(shown.hole).toBe('frost')
    expect(shown.dealer).toEqual(['TC', null])
    expect(shown.objects.mirror).toBe(true)
    // it turns for everyone at the settlement
    await t.feed(views.slice(at + 1))
    expect(steps(t).filter((s) => s.startsWith('hole'))).toEqual(['hole:slow'])
    expect(tableOf(t.scene).objects.mirror).toBe(false)
  })

  it('Divisão livre: the blade parts the pair, and later splits need no other card', async () => {
    const { t, views } = own('free_split_4'), at = playAt('free_split_4')
    await t.feed(views.slice(0, at + 1))
    expect(steps(t).filter((s) => s.startsWith('blade'))).toEqual(['blade:in', 'blade:spark'])
    await t.feed(views.slice(at + 1, at + 3))
    expect(tableOf(t.scene).piles).toEqual([50, 0, 50, 50, 50])
    await t.feed(views.slice(at + 3))
    expect(tableOf(t.scene).objects.blade).toBe(false)
  })

  it('Bandeira branca from the last seat: the hand is given up before the crupiê plays', async () => {
    const at = playAt('flag_mine_last'), { t, views } = await before('flag_mine_last', at)
    await t.feed([views[at]!])
    const order = t.beats.map((b) => b.step)
    expect(order.indexOf('played')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf('played')).toBeLessThan(order.indexOf('surrender'))
    expect(order.indexOf('surrender')).toBeLessThan(order.indexOf('hole'))
    expect(t.scene.table!.objects.flag).toBe(0)
  })

  it('Seguro: the card itself covers the one that busted me, then the brass token and it go back to the shoe', async () => {
    const at = playAt('insurance_bust'), { t, views } = await before('insurance_bust', at)
    const bust = t.scene.world.cards.get(handKey(2, 0, 2))!, over = [...bust.p]
    t.ctl.apply(views[at]!, {})
    await t.tick(0.6)
    const card = flying(t)!
    expect(Math.hypot(card.p[0] - over[0]!, card.p[2] - over[2]!)).toBeLessThan(0.02)
    expect(t.scene.table!.tokenFly).toEqual([])
    await t.tick(0.35)
    const [token] = t.scene.table!.tokenFly
    expect(Math.hypot(token!.p[0] - over[0]!, token!.p[2] - over[2]!)).toBeLessThan(0.3)
    await t.playAll()
    expect(steps(t).filter((s) => s.startsWith('insurance'))).toEqual(['insurance:s2'])
    expect(tableOf(t.scene)).toEqual(expected(views[at]!, 2))
  })

  it('two cards in one turn: what I saw stays while the gala comes in', async () => {
    const { t, views } = own('play_two_types'), at = playAt('play_two_types')
    await t.feed(views.slice(0, at + 2))
    const shown = tableOf(t.scene)
    expect([shown.hole, shown.objects.mirror, shown.objects.coupe]).toEqual(['frost', true, true])
  })
})

describe('a collective card', () => {
  it('of mine plays in full, though the turn is still mine: my waiting never cuts it', async () => {
    const at = playAt('limit_25'), { t, views } = await before('limit_25', at)
    t.ctl.apply(views[at]!, {})
    await t.tick(1.7)
    expect(t.ctl.busy).toBe(true)
    expect(steps(t).filter((s) => s.startsWith('dial'))).toEqual(['dial:22', 'dial:23', 'dial:24', 'dial:25'])
    expect(t.scene.renderer.printMix).toBeLessThan(1)
    await t.tick(2.2)
    expect(t.ctl.myDecision).toBe(true)
  })

  it('acts where it lands, at once: the dial, the glass, the smoke', async () => {
    for (const [name, step] of [['limit_25', 'dial:25'], ['drunk_18', 'glass'], ['curse_three_rounds', 'smoke']] as const) {
      const at = playAt(name), { t, views } = await before(name, at)
      await t.feed([views[at]!])
      const order = steps(t)
      expect(order, name).toContain(step)
      expect(order.findIndex((s) => s.startsWith('played'))).toBeLessThan(order.indexOf(step))
      t.ctl.dispose()
    }
  })

  it('played as the last move, it rules the settlement and is gone with the round', async () => {
    const at = OWN_SCENARIOS.curse_three_rounds.steps.lastIndexOf('5:play_card:blackjack.moving_target:choice=19')
    const { t, views } = await before('curse_three_rounds', at)
    await t.feed([views[at]!])
    const order = steps(t), dial = order.filter((s) => s.startsWith('dial:'))
    expect(dial).toEqual(['dial:20', 'dial:19', 'dial:20', 'dial:21'])
    expect(order.indexOf('dial:19')).toBeLessThan(order.findIndex((s) => s.startsWith('hole')))
    expect(tableOf(t.scene)).toEqual(expected(views[at]!, 2))
  })
})

describe('the Limite móvel hits every hand on the felt', () => {
  it('19: the arcs burn to it, a hand that stood on 20 busts and a made blackjack cools to 11, one after the other', async () => {
    const at = playAt('limit_19_table'), { t, views } = await before('limit_19_table', at)
    await t.feed([views[at]!])
    const said = steps(t).filter((s) => s.startsWith('say:'))
    expect(said).toEqual(['say:s0:falls 11', 'say:s1:bust 20'])
    const order = steps(t)
    expect(order.indexOf('dial:19')).toBeLessThan(order.indexOf('say:s0:falls 11'))
    expect(t.scene.print!.lines.map((l) => l.text)).toEqual(['LIMITE 19 · SEM BLACKJACK', 'O DEALER PARA EM 15', ''])
    // each is told once: the bust is not said again as a stand
    expect(order.filter((s) => s.startsWith('stand') || s.startsWith('bust'))).toEqual(['bust:s1'])
    expect(tableOf(t.scene)).toEqual(expected(views[at]!, 2))
  })

  it('each takes its own moment: 0.6 s for the blackjack, 0.45 s for the bust', async () => {
    const at = playAt('limit_19_table'), { t, views } = await before('limit_19_table', at)
    t.ctl.apply(views[at]!, {})
    const when: Record<string, number> = {}
    for (let k = 0; k < 80 && !when.bust; k++) {
      await t.tick(0.05)
      const said = steps(t)
      if (!when.falls && said.includes('say:s0:falls 11')) when.falls = k * 0.05
      if (!when.bust && said.includes('say:s1:bust 20')) when.bust = k * 0.05
    }
    expect(when.bust! - when.falls!).toBeGreaterThan(0.54)
    expect(when.bust! - when.falls!).toBeLessThan(0.76)
  })

  it('a blackjack of mine falls too, and the cartouche says so', async () => {
    const at = playAt('limit_19_table')
    // the seat whose blackjack falls is mine
    const mine = (v: BlackjackView): BlackjackView => ({ ...v, you: null })
    const { views } = own('limit_19_table'), t = makeTable({ seat: 0 })
    await t.feed(views.slice(0, at).map(mine))
    await t.feed([mine(views[at]!)])
    expect(t.cartouches.some((c) => c.message === 'my falls 11')).toBe(true)
  })

  it('25 busts no one, but a made blackjack is now a plain 21', async () => {
    const at = playAt('limit_25'), { t, views } = await before('limit_25', at)
    await t.feed([views[at]!])
    expect(steps(t).filter((s) => s.startsWith('say:') || s.startsWith('bust'))).toEqual(['say:s0:falls 21'])
    expect(t.scene.print!.lines[0]!.text).toBe('LIMITE 25 · SEM BLACKJACK')
  })
})

describe('the cartouche under the own-turn rules', () => {
  const last = (t: Table) => t.cartouches.at(-1)!

  it('says the round while no rule of the table is on, and nothing of what comes next', async () => {
    const { t, views } = own('gala_win')
    await t.feed(views.slice(0, 9))
    expect(last(t)).toMatchObject({ on: false, round: true, name: 'round 3/10', desc: 'house rules', next: null })
  })

  it('names the rule and who played it', async () => {
    const bot = await before('drunk_bot', playAt('drunk_bot'))
    await bot.t.feed([bot.views[playAt('drunk_bot')]!])
    expect(last(bot.t)).toMatchObject({ on: true, round: false, name: 'rule blackjack.drunk_dealer15', desc: `for all, ${NAMES[0]!.name}` })
    const mine = await before('limit_25', playAt('limit_25'))
    await mine.t.feed([mine.views[playAt('limit_25')]!])
    expect(last(mine.t)).toMatchObject({ name: 'rule blackjack.moving_target25', desc: 'for all, me' })
  })

  it('joins two, with who played them', async () => {
    const { t, views } = own('two_collective')
    await t.feed(views.slice(0, 11))
    expect(last(t)).toMatchObject({ name: 'tiny blackjack.drunk_dealer15 + tiny blackjack.moving_target25', desc: `by ${NAMES[1]!.name}, me` })
  })

  it('counts the rounds the curse has left', async () => {
    const { t, views } = own('curse_three_rounds')
    await t.feed(views.slice(0, 14))
    expect(last(t).desc).toBe('for all, me, 2 left')
  })

  it('the rule shows as its card lands, not after all it does', async () => {
    const at = playAt('limit_19_table'), { t, views } = await before('limit_19_table', at)
    t.ctl.apply(views[at]!, {})
    for (let k = 0; k < 40 && !steps(t).some((s) => s.startsWith('dial:')); k++) await t.tick(0.05)
    expect(last(t)).toMatchObject({ on: true, name: 'rule blackjack.moving_target19' })
    expect(t.ctl.busy).toBe(true)
  })

  it("any play speaks there: who plays what, then what it does", async () => {
    const at = playAt('gala_bot'), { t, views } = await before('gala_bot', at)
    await t.feed([views[at]!])
    const said = t.cartouches.map((c) => c.message).filter((m, i, all) => m !== null && m !== all[i - 1])
    expect(said).toEqual([`${NAMES[1]!.name} plays blackjack.gala_round`, 'does blackjack.gala_round'])
    // mine goes straight to what it does
    const me = await before('gala_win', playAt('gala_win'))
    await me.t.feed([me.views[playAt('gala_win')]!])
    expect(me.t.cartouches.some((c) => c.message === 'does blackjack.gala_round')).toBe(true)
    expect(me.t.cartouches.some((c) => c.message?.includes('plays'))).toBe(false)
  })
})

describe('new chaos cards, before the bets of rounds 2, 5 and 8', () => {
  it('leave the shoe one after the other, a seat with two gets none, and mine stops to be read', async () => {
    const { t, views } = await before('deal_round_2', 12)
    t.ctl.apply(views[12]!, {})
    const when: Record<string, number> = {}
    const first = () => steps(t).filter((s) => s.startsWith('newCard:'))
    for (let k = 0; k < 400 && t.ctl.busy; k++) {
      await t.tick(0.05)
      for (const s of first()) when[s] ??= k * 0.05
      const mine = t.scene.world.cards.get(chaosKey(1))
      if (when['newCard:s2'] !== undefined && !when.rest && mine && mine.p[1] < 0.1) when.rest = k * 0.05
    }
    expect(first()).toEqual(['newCard:s1', 'newCard:s3', 'newCard:s4', 'newCard:s5', 'newCard:s2'])
    const gap = when['newCard:s5']! - when['newCard:s1']!
    expect(gap).toBeGreaterThan(0.28)
    expect(gap).toBeLessThan(0.45)
    // 0.6 s to the stage, 1.6 s there, then down beside the others
    expect(when.rest! - when['newCard:s2']!).toBeGreaterThan(0.6 + 1.6)
    expect(when.rest! - when['newCard:s2']!).toBeLessThan(0.6 + 1.6 + 0.5)
    expect(t.cartouches.some((c) => c.message === 'new blackjack.white_flag')).toBe(true)
    expect(tableOf(t.scene)).toEqual(expected(views[12]!, 2))
  })

  it('mine stands face up, 112 px wide', async () => {
    const { t, views } = await before('deal_round_2', 12)
    t.ctl.apply(views[12]!, {})
    for (let k = 0; k < 400 && !steps(t).includes('newCard:s2'); k++) await t.tick(0.05)
    await t.tick(0.5)
    const card = t.scene.world.cards.get(chaosKey(1))!
    expect(faceDown(card.q)).toBe(false)
    expect(card.s * CARD_W * PX).toBeCloseTo(STAGE_W, 0)
  })

  it('a skip leaves the cards where the view has them', async () => {
    const { t, views } = await before('deal_round_2', 12)
    t.ctl.apply(views[12]!, {})
    for (let k = 0; k < 400 && !steps(t).includes('newCard:s1'); k++) await t.tick(0.05)
    t.stage.skip()
    await t.playAll()
    expect(tableOf(t.scene)).toEqual(expected(views[12]!, 2))
    expect(t.beats.filter((b) => b.step === 'error')).toEqual([])
  })
})
