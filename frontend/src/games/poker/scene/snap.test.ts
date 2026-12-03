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

describe('the scenarios the table paints', () => {
  it('are every scenario: the table paints every chaos card the server views hold', () => {
    expect(paintedScenarios().map(([name]) => name)).toEqual(Object.keys(SCENARIOS))
  })
})
