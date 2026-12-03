import { describe, expect, it } from 'vitest'
import { expected, makeScene, paintedScenarios, SCENARIOS, tableOf } from './harness'

const NAMES = ['Ana', 'A Rocha', 'O Maníaco', 'O Pescador', 'Bia', 'Caio']

describe('a table that matches a view', () => {
  it('draws exactly what each fixture view says', () => {
    for (const [name, scenario] of paintedScenarios()) {
      for (const phone of [false, true]) {
        const scene = makeScene({ phone })
        scenario.views.forEach((view, i) => {
          scene.snap(view, NAMES)
          expect(tableOf(scene), `${name} view ${i} (${scenario.steps[i]})${phone ? ' phone' : ''}`).toEqual(expected(view))
        })
      }
    }
  })

  it('an eliminated seat shows no chaos cards', () => {
    const scenario = SCENARIOS.knockout_doubled
    const last = scenario.views.at(-1)!
    const out = last.seats.find((s) => s.eliminated)!
    const scene = makeScene({ phone: false })
    // even if the server still counted cards in its hand, an eliminated seat's plate shows none
    scene.snap({ ...last, seats: last.seats.map((s) => (s.seat === out.seat ? { ...s, chaos_hand_size: 2 } : s)) }, NAMES)
    expect(tableOf(scene).seats[out.seat]!.chaosBacks).toBe(0)
  })
})

describe('the scenarios the table cannot paint yet', () => {
  it('are exactly the wave 1 cards, waiting for the kit to paint their faces', () => {
    const painted = new Set(paintedScenarios().map(([name]) => name))
    const left = Object.keys(SCENARIOS).filter((name) => !painted.has(name as keyof typeof SCENARIOS)).sort()
    expect(left).toEqual([
      'burn_mine', 'burn_then_turn', 'gag_armable', 'gag_bot', 'gag_mine', 'gag_round_over', 'net_lost', 'net_mine',
      'step_bot', 'step_held_win', 'step_mine', 'step_sank', 'swap_bot', 'swap_mine', 'xray_dealt', 'xray_mine',
      'xray_other', 'xray_then_burn',
    ])
  })
})
