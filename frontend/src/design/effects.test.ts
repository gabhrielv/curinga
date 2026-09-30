import confetti from 'canvas-confetti'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { burstChaos, burstVictory } from './effects'
import { setUserReducedMotion } from './motion'

vi.mock('canvas-confetti', () => ({ default: vi.fn() }))

function systemPrefersReducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduce && query.includes('reduce'), media: query }))
}

function colorsOfLastBurst(): string[] {
  const options = vi.mocked(confetti).mock.lastCall?.[0]
  return options?.colors ?? []
}

describe('particle effects', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.mocked(confetti).mockClear()
    setUserReducedMotion(null)
  })

  it('bursts gold for a victory and chaos colors only for chaos', () => {
    systemPrefersReducedMotion(false)
    burstVictory()
    expect(colorsOfLastBurst()).toContain('#ffc000')
    expect(colorsOfLastBurst()).not.toContain('#3cffd0')
    burstChaos()
    expect(colorsOfLastBurst()).toEqual(expect.arrayContaining(['#3cffd0', '#5200ff']))
  })

  it('stays still when the system asks for reduced motion', () => {
    systemPrefersReducedMotion(true)
    burstVictory()
    burstChaos()
    expect(confetti).not.toHaveBeenCalled()
  })

  it('stays still when the account setting asks for reduced motion', () => {
    systemPrefersReducedMotion(false)
    setUserReducedMotion(true)
    burstVictory()
    expect(confetti).not.toHaveBeenCalled()
  })
})
