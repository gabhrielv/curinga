import { describe, expect, it } from 'vitest'
import { i18n } from '../../i18n'
import { clocksNow, hudData, reviewLines } from './hud'
import { CARD_SCENARIOS, SCENARIOS, type CardScenario } from './scene/harness'

describe('hudData', () => {
  it('counts my material advantage from what each side took', () => {
    const d = hudData(SCENARIOS.capture.views.at(-1)!) // exd5 Qxd5: one pawn each
    expect(d.advantage).toBe(0)
    expect(hudData(CARD_SCENARIOS.ice_knocks_out.views.at(-1)!).advantage).toBe(3) // a knight knocked out
  })

  it('knows whose turn it is and how the match ended', () => {
    const start = hudData(SCENARIOS.opening.views[0]!)
    expect(start).toMatchObject({ clean: true, myTurn: true, over: false, myColor: 'white' })
    expect(hudData(SCENARIOS.resign.views.at(-1)!)).toMatchObject({ over: true, iWon: true, draw: false })
    expect(hudData(SCENARIOS.draw_agreement.views.at(-1)!)).toMatchObject({ over: true, draw: true })
  })

  it('a card on the table, live or announced, the Fog or a second move to make: not a position for Stockfish', () => {
    const clean = (name: CardScenario, i: number) => hudData(CARD_SCENARIOS[name].views.at(i)!).clean
    expect(clean('ice_slides', 0)).toBe(true) // a card in a hand changes nothing yet
    expect(clean('ice_slides', 1)).toBe(false) // announced
    expect(clean('ice_slides', -1)).toBe(false) // at work
    expect(clean('fog_on_me', 2)).toBe(false)
    expect(clean('fog_on_me', -1)).toBe(true) // it lifted
    expect(clean('haste_second', -1)).toBe(false)
  })

  // Found in review (24/12/2026): the plate said "Stockfish" with an Amazona on the board and no card at
  // work, while the AI that knows the chaos played.
  it('a piece Stockfish does not know, long after its card: not a position for Stockfish', () => {
    const view = CARD_SCENARIOS.mutation_promotes.views.at(-1)!
    expect(view.cards).toEqual([])
    expect(view.board).toMatch(/z/i)
    expect(hudData(view).clean).toBe(false)
  })
})

describe('reviewLines', () => {
  it('words each key moment with its move number and the chances', () => {
    const t = i18n.getFixedT('pt-BR')
    const lines = reviewLines({
      chances: [50, 52, 30], marks: [null, '??'],
      moments: [
        { kind: 'swing', ply: 23, color: 'black', piece: 'q', square: 'h4', before: 62.4, after: 30.6 },
        { kind: 'missed_mate', ply: 10, color: 'white', piece: 'q', square: 'f7', before: 90, after: 70, mate: 2 },
        { kind: 'chaos', ply: 14, color: 'white', piece: 'r', square: 'a4', before: 55, after: 20, event: 'burn' },
      ],
    }, t)
    expect(lines).toEqual(['12. a partida virou (62% → 31%)', '6. havia mate em 2', '8. a Lava decidiu (55% → 20%)'])
  })
})

// Bug found while testing (18/10/2026): without WebGL the clocks read 0:00,0 all match long; the
// 3D scene was the only one counting them.
describe('clocksNow', () => {
  const view = SCENARIOS.time.views[1]! // after 1. e4: white 65 s (the increment), black 60 s to move

  it("reads each side's time from the view, and runs the clock of the side to move", () => {
    expect(clocksNow(view, null, 0, null)).toEqual({ w: 65, b: 60 })
    expect(clocksNow(view, 42_000, 30_000, null)).toEqual({ w: 65, b: 12 })
    expect(clocksNow(view, 20_000, 30_000, null)).toEqual({ w: 65, b: 0 }) // never below zero
  })

  // Found in review (18/10/2026): a pause put the running clock back to the turn's start.
  it('stands still in a pause at what was left when it began', () => {
    expect(clocksNow(view, 42_000, 30_000, 30_000)).toEqual({ w: 65, b: 12 })
    expect(clocksNow(view, 42_000, 95_000, 30_000)).toEqual({ w: 65, b: 12 }) // a minute later, the same
  })

  it('stops after the end, and is not there without a clock', () => {
    expect(clocksNow(SCENARIOS.time.views.at(-1)!, 42_000, 30_000, null)?.b).toBe(0)
    expect(clocksNow(SCENARIOS.no_clock.views[0]!, 42_000, 30_000, null)).toBeNull()
  })
})
