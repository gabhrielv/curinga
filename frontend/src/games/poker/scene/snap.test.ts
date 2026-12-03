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

describe('where a tap lands', () => {
  it('my own cards take the Troca\'s tap, over where they lie', () => {
    const view = SCENARIOS.swap_mine.views[0]! // I am seat 1, holding 7♠ 2♦
    const scene = makeScene({ phone: true })
    scene.snap(view, NAMES)
    for (const i of [0, 1]) {
      const card = scene.world.cards.get(`s1:${i}`)!
      const [x, y] = scene.renderer.toScreen(card.p[0], card.p[1], card.p[2])
      const rect = scene.screenRect({ kind: 'hole', i })!
      expect(rect.x + rect.width / 2).toBeCloseTo(x)
      expect(rect.y + rect.height / 2).toBeCloseTo(y)
      expect(rect.width).toBeGreaterThan(20)
    }
    expect(scene.screenRect({ kind: 'hole', i: 2 })).toBeNull()
  })
})
