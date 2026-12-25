import { describe, expect, it } from 'vitest'
import { type Footprint, touching } from '../../kit/scene/fit'
import { footprints } from './fit'
import { makeScene } from './harness'
import { plateScale } from './layout'
import type { SeatModel, TableModel } from './model'

// the phone at full screen and in the browser, whose bars take some of its height (Safari, Chrome on Android, a narrow 360)
const SIZES = { desktop: [[1280, 720], [1440, 900], [1920, 1080]], phone: [[390, 844], [412, 915], [360, 740], [390, 750], [412, 780], [390, 664], [360, 700]] } as const
const FAN = ['poker.wild_card', 'poker.spy_card', 'poker.three_cards', 'poker.inverted_hand', 'poker.wild_card']
const BOARD = ['QD', '9H', '4C', '2S', 'KH']

/** Every seat in the hand with cards, a bet and chaos backs; the board, the pot, the discs, the fan
 * full, two chaos cards in my hand. `large`: the most chips a room holds (6 x 2000) on one seat and the pot. */
function full(n: number, large: boolean, shown: boolean, deciding: number, threeMine = false, moved = false): TableModel {
  const total = 2000 * n
  const bets = Array.from({ length: n }, (_, k) => [120, 480, 1200, 60, 2000, 300][k]! * (large ? 1 : 0.25))
  const pot = large ? Math.round(total * 0.3) : 900
  const small = large ? 400 : 2000
  const seats: SeatModel[] = Array.from({ length: n }, (_, place) => ({
    seat: place, place, name: `Seat ${place}`, bet: bets[place]!, folded: false, eliminated: false, wilds: [], chaos: 2,
    cards: place === 0 ? ['AS', 'KD', 'QC'].slice(0, threeMine ? 3 : 2) : Array.from({ length: place % 2 ? 3 : 2 }, (_, k) => (shown ? ['7H', '7S', '2D'][k]! : null)),
    shown: shown && place !== 0, chips: small,
  }))
  const rest = total - seats.reduce((s, x) => s + x.chips + x.bet, 0) - pot
  seats[Math.min(2, n - 1)]!.chips += Math.max(0, rest)
  return {
    n, me: 0, seats, board: moved && !shown ? BOARD.slice(0, 3) : BOARD, inverted: false, pot, button: 0, sb: 1 % n, bb: 2 % n,
    active: FAN, myChaos: threeMine ? ['poker.spy_card'] : ['poker.spy_card', 'poker.three_cards'], deciding, spied: null, spiedSeats: [], peeked: null, hand: 7,
    // `moved`: on the flop, two Trocas and three Queimas in the pile and a Raio-X+'s two cards half out of the box,
    // the Mordaça's ribbon on the pot, and a Rede and a Degrau by every seat; at a showdown (`shown`) the board
    // is out and the ribbon gone (the Raio-X's card was dealt, the cap ended with the betting), the rest stays
    pile: moved ? [{ singed: false }, { singed: true }, { singed: false }, { singed: true }, { singed: true }] : [],
    // two of them only in a run (a Raio-X+, a Três cartas+), whose tables have three seats at most
    halfOut: moved && !shown ? ['JH', 'QS'].slice(0, n <= 3 ? 2 : 1) : [],
    ribbon: moved && !shown,
    objects: moved ? seats.flatMap((s) => [{ kind: 'net' as const, place: s.place }, { kind: 'step' as const, place: s.place }]) : [],
  }
}

describe('the fit (spec F2 §7.3)', () => {
  // one case per screen size: each runs every seat count, pile size, open hand and hourglass place (a whole sweep
  // over the ten sizes outran the test timeout on a loaded machine)
  for (const [layout, sizes] of Object.entries(SIZES)) {
    for (const [w, h] of sizes) {
      it(`nothing touches anything on screen with the table full: ${layout} ${w}x${h}`, () => {
        const found: string[] = []
        for (let n = 2; n <= 6; n++) {
          for (const large of [false, true]) {
            for (const [shown, threeMine, moved] of [[false, false, false], [true, false, false], [false, true, false], [false, false, true], [true, false, true], [false, true, true]] as const) {
              for (let deciding = 0; deciding < n; deciding++) {
                const scene = makeScene({ phone: layout === 'phone', size: [w, h] })
                scene.placeModel(full(n, large, shown, deciding, threeMine, moved))
                for (const hit of touching(footprints(scene.world, scene.renderer.camera.scale))) {
                  found.push(`n=${n}${large ? ' large' : ''}${shown ? ' shown' : ''}${threeMine ? ' three-mine' : ''}${moved ? ' moved' : ''} hourglass@${deciding}: ${hit}`)
                }
              }
            }
          }
        }
        expect([...new Set(found)]).toEqual([])
      })
    }
  }

  // the shortest phone the table is drawn for (a 390 × 844 under Safari's bars): the wave 1 objects stand clear of
  // everything on it too (the table itself is not yet clear there with six hands open: its own follow-up)
  it('two objects per seat at 390 × 633 touch nothing', () => {
    const found: string[] = []
    for (let n = 2; n <= 6; n++) {
      for (const large of [false, true]) {
        for (const [shown, threeMine] of [[false, false], [true, false], [false, true]] as const) {
          for (let deciding = 0; deciding < n; deciding++) {
            const scene = makeScene({ phone: true, size: [390, 633] })
            scene.placeModel(full(n, large, shown, deciding, threeMine, true))
            for (const hit of touching(footprints(scene.world, scene.renderer.camera.scale))) {
              if (/\b(net|step|ribbon) \[/.test(hit)) found.push(`n=${n}${large ? ' large' : ''}${shown ? ' shown' : ''}${threeMine ? ' three-mine' : ''} hourglass@${deciding}: ${hit}`)
            }
          }
        }
      }
    }
    expect([...new Set(found)]).toEqual([])
  })

  it('a medallion stands turned to the camera: its footprint covers all the felt it hides on screen', () => {
    for (const [w, h] of SIZES.phone) {
      const scene = makeScene({ phone: true, size: [w, h] })
      scene.placeModel(full(6, false, false, 0))
      const world = scene.world, cam = scene.renderer.camera.scale
      const S = Math.sin((world.elev * Math.PI) / 180), k = plateScale(world, cam)
      const g = world.geo[1]!
      // on screen the medallion is a disc 0.42k across standing 0.91k above its plate's foot: on the felt, 1/S of that deep
      const cz = g.sign[1] + (0.91 * k) / S, rz = (0.42 * k) / S
      const fp = footprints(world, cam)
      for (const dz of [-0.97 * rz, 0.97 * rz]) {
        const probe: Footprint = { id: 'probe', kind: 'probe', t: 'c', x: g.sign[0], z: cz + dz, hw: 0, hd: 0, c: 1, s: 0, r: 0.02 }
        expect(touching([...fp, probe]).some((s) => s.includes('[probe]') && s.includes('medal [sign1]')), `${w}x${h} ${dz > 0 ? 'top' : 'bottom'}`).toBe(true)
      }
    }
  })
})

