import { describe, expect, it } from 'vitest'
import { touching } from '../../kit/scene/fit'
import type { BlackjackView } from '../../../net/protocol'
import { footprints } from './fit'
import { hand, makeScene, NAMES, type SeatInfo, tableView } from './harness'
import { CARD_W, REFERENCE_SIZES } from './layout'

const FIVE = ['2S', '3H', '4D', '2C', '5S']
const others5 = (me: number) => Object.fromEntries([0, 1, 2, 3, 4, 5].filter((s) => s !== me).map((s) => [s, [hand(FIVE, 16)]]))
const LONG: SeatInfo[] = NAMES.map((n, i) => ({ ...n, name: i === 2 ? n.name : 'Maximiliano Fernandes' }))

describe.each(REFERENCE_SIZES.map(([w, h]) => ({ w, h })))('nothing touches at $w x $h', ({ w, h }) => {
  const clear = (view: BlackjackView, seats: SeatInfo[] = NAMES) => {
    const scene = makeScene({ size: [w, h] })
    scene.snap(view, view.you?.seat ?? null, seats)
    expect(touching(footprints(scene))).toEqual([])
    return scene
  }

  it('6 seats with 5-card hands', () => {
    for (let me = 0; me < 6; me++) {
      clear(tableView({ me, hands: { ...others5(me), [me]: [hand(FIVE, 16)] }, dealer: ['KS'], hidden: 1, turn: { seat: me, hand: 0 } }))
      // the crupiê's five, and a seat on its turn
      clear(tableView({ me, hands: { ...others5(me), [me]: [hand(FIVE, 16, { stood: true })] }, dealer: ['2S', '3D', '4C', '2H', '6S'], turn: null }))
    }
  })

  it("a bot's split at rest", () => {
    for (const seat of [0, 1, 3, 4, 5]) {
      const split = [hand(['8S', '3D', 'TC', '2H'], 23, { busted: true }), hand(['8H', 'KD', '2S', 'AC', '3C'], 24, { busted: true, doubled: true, bet: 100 })]
      clear(tableView({ me: 2, hands: { ...others5(2), [seat]: split, 2: [hand(['TS', '9H'], 19)] }, dealer: ['KS'], hidden: 1, turn: { seat: 2, hand: 0 } }))
    }
  })

  it('my split', () => {
    const mine = [hand(['8S', '3D', 'TC'], 21), hand(['8H', 'KD', '2S', 'AC'], 21, { doubled: true, bet: 100 })]
    clear(tableView({ me: 2, hands: { ...others5(2), 2: mine }, dealer: ['KS'], hidden: 1, turn: { seat: 2, hand: 1 } }))
    // my double: the third card sideways, a second pile beside the bet
    clear(tableView({ me: 2, hands: { ...others5(2), 2: [hand(['5S', '6D', 'TC'], 21, { doubled: true, bet: 1000 })] }, dealer: ['KS'], hidden: 1, turn: null }))
  })

  it('four hands of four cards of mine under the Divisão livre, one in play and three waiting, with a bot split in four', () => {
    const FREE = [2, 3].map((owner) => ({ id: 'blackjack.free_split', owner, hand: 0, params: {}, upgraded: false }))
    const four = (stood: number) => [
      hand(['8S', '2D', '3C', '4H'], 17, { stood: stood > 0 }), hand(['8C', '2H', '3S', '4D'], 17, { stood: stood > 1 }),
      hand(['8D', '2S', '3H', '4C'], 17, { stood: stood > 2 }), hand(['8H', '2C', '3D', '5S'], 18, { doubled: true, bet: 100 }),
    ]
    for (const turn of [0, 1, 3]) {
      const scene = clear(tableView({ me: 2, hands: { ...others5(2), 2: four(turn) }, dealer: ['KS'], hidden: 1, turn: { seat: 2, hand: turn }, plays: FREE }))
      // my four hands, each on its own: the three waiting ones on the row
      const mine = footprints(scene).filter((f) => f.id.startsWith('hand:0:'))
      expect(new Set(mine.map((f) => f.id)).size).toBe(4)
      expect(mine.filter((f) => f.id !== `hand:0:${turn}` && Math.abs(f.z - scene.layout!.row.z) < 0.2)).toHaveLength(12)
    }
    // a bot's four hands at rest in its column, and mine all done
    clear(tableView({ me: 2, hands: { ...others5(2), 3: four(4).map((h) => ({ ...h, stood: true })), 2: four(4).map((h) => ({ ...h, stood: true })) }, dealer: ['KS'], hidden: 1, turn: { seat: 4, hand: 0 }, plays: FREE }))
  })

  it("a bot's split in three or four on the middle stage, on its turn", () => {
    const CARDS = ['8S', '2D', '3C', '4H', '2S', 'AC']
    for (const seats of [2, 4, 6]) {
      const me = seats === 6 ? 2 : 0
      for (let seat = 0; seat < seats; seat++) {
        if (seat === me) continue
        for (const shape of [[5, 5], [2, 5, 3], [4, 4, 4, 4], [6, 3, 3, 6]]) {
          const hands = { ...Object.fromEntries(Array.from({ length: seats }, (_, s) => [s, [hand(FIVE, 16)]])), [seat]: shape.map((n, i) => hand(CARDS.slice(0, n), 17, i === shape.length - 1 ? { doubled: true, bet: 100 } : {})) }
          const scene = clear(tableView({ me, seats, hands, dealer: ['KS'], hidden: 1, turn: { seat, hand: 1 } }))
          // eighteen cards in four hands on the shortest phone are the smallest: 21 px wide, 33 with room
          const card = [...scene.world.cards.values()].find((o) => o.key.startsWith(`s${seat}:`))!
          expect(card.s * CARD_W * scene.layout!.scale, shape.join('+')).toBeGreaterThanOrEqual(21)
        }
      }
    }
  })

  it('long names', () => {
    clear(tableView({ me: 2, hands: { ...others5(2), 2: [hand(FIVE, 16)] }, dealer: ['KS'], hidden: 1, turn: { seat: 2, hand: 0 }, chaosCounts: [3, 3, 0, 3, 3, 3] }), LONG)
    clear(tableView({ me: 2, phase: 'betting', bets: [500, 500, null, 500, 500, 500], chaosCounts: [3, 3, 0, 3, 3, 3] }), LONG)
  })

  it('a balance of 1.234.567', () => {
    const chips = [1234567, 1234567, 1234567, 1234567, 1234567, 1234567]
    clear(tableView({ me: 2, chips, hands: { ...others5(2), 2: [hand(FIVE, 16)] }, dealer: ['KS'], hidden: 1, turn: { seat: 2, hand: 0 }, chaos: ['blackjack.moving_target', 'blackjack.cursed_card', 'blackjack.drunk_dealer'] }))
    clear(tableView({ me: 2, chips, phase: 'betting', bets: [null, null, 1234567, null, null, null] }))
  })

  it('two collective cards in play', () => {
    const active = [{ id: 'blackjack.drunk_dealer', params: { variant: 'hit_to_18', threshold: 18 }, owner: 1, remaining: 1 }, { id: 'blackjack.moving_target', params: { target: 19 }, owner: 4, remaining: 1 }]
    clear(tableView({ me: 2, target: 19, threshold: 18, active, hands: { ...others5(2), 2: [hand(FIVE, 16)] }, dealer: ['2S', '3D', '4C', '2H', '6S'], turn: null }))
    clear(tableView({ me: 2, target: 19, threshold: 18, active, phase: 'betting' }))
  })

  it('my three chaos cards and the Draft stake', () => {
    const chaos = ['blackjack.moving_target', 'blackjack.cursed_card', 'blackjack.drunk_dealer']
    clear(tableView({ me: 2, phase: 'betting', chaos, stake: 'blackjack.bust_insurance' }))
    // during the round: my cards by my hand, the stake beside the crupiê's five
    clear(tableView({ me: 2, chaos, stake: 'blackjack.bust_insurance', hands: { ...others5(2), 2: [hand(FIVE, 16)] }, dealer: ['2S', '3D', '4C', '2H', '6S'], turn: null }))
    // the fourth card, to discard
    clear(tableView({ me: 2, phase: 'discarding', chaos: [...chaos, 'blackjack.bust_insurance'], stake: null }))
  })

  it('every seat count, on every seat', () => {
    for (let n = 2; n <= 6; n++) {
      for (let me = 0; me < n; me++) {
        const hands = Object.fromEntries(Array.from({ length: n }, (_, s) => [s, [hand(FIVE, 16)]]))
        clear(tableView({ seats: n, me, hands, dealer: ['KS'], hidden: 1, turn: { seat: me, hand: 0 } }), NAMES.slice(0, n))
      }
    }
  })
})

describe('the fit test itself', () => {
  it('fails on any touch', () => {
    const scene = makeScene({ size: [390, 633] })
    scene.snap(tableView({ me: 2, hands: { ...others5(2), 2: [hand(FIVE, 16)] }, dealer: ['KS'], hidden: 1, turn: { seat: 2, hand: 0 } }), 2, NAMES)
    const fp = footprints(scene)
    expect(touching(fp)).toEqual([])
    // one of my cards slid over my circle's chips
    const mine = fp.find((f) => f.kind === 'card' && f.id === 'hand:0')!
    const pile = fp.find((f) => f.kind === 'chips')!
    expect(touching([...fp, { ...mine, id: 'stray', x: pile.x, z: pile.z }]).length).toBeGreaterThan(0)
    // everything the table shows is in the list
    for (const kind of ['card', 'plate', 'medal', 'chips', 'shoe', 'hud']) expect(fp.some((f) => f.kind === kind), kind).toBe(true)
  })
})
