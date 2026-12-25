import { describe, expect, it } from 'vitest'
import { dangerOf } from './danger'

describe('the danger of a debt', () => {
  it.each([
    [0, 0, 0], [22_500, 0, 0], [25_000, 11, 0], [37_500, 67, 0.5], [45_000, 100, 0.8], [50_000, 100, 1], [80_000, 100, 1],
  ])('%i of 50,000 is %i%% red, the paper burnt %f', (debt, red, burnt) => {
    const { '--debt': ink, '--worry': worry } = dangerOf(debt, 50_000)
    expect(ink).toBe(`color-mix(in srgb, var(--blood) ${red}%, var(--color-ink))`)
    expect(worry).toBeCloseTo(burnt)
  })
})
