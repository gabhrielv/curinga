import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { burstChaos, burstGold, burstVictory } from './effects'
import { setUserReducedMotion } from './motion'

const { fire } = vi.hoisted(() => ({ fire: vi.fn() }))
vi.mock('canvas-confetti', () => ({ default: { create: vi.fn(() => fire) } }))

function systemPrefersReducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduce && query.includes('reduce'), media: query }))
}

function colorsOfLastBurst(): string[] {
  const options = fire.mock.lastCall?.[0] as { colors?: string[] } | undefined
  return options?.colors ?? []
}

describe('particle effects', () => {
  // The test setup reports no 2D canvas (jsdom has none); these tests draw on a stand-in one.
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    fire.mockClear()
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

  it('fires from one canvas of its own, without a blob: worker (strict CSP)', async () => {
    systemPrefersReducedMotion(false)
    vi.resetModules() // a fresh module, so the lazily created canvas is created in this test
    const effects = await import('./effects')
    const { default: fresh } = await import('canvas-confetti')
    effects.burstVictory()
    effects.burstChaos()
    expect(fresh.create).toHaveBeenCalledTimes(1)
    expect(fresh.create).toHaveBeenCalledWith(undefined, expect.objectContaining({ useWorker: false }))
  })

  it('draws nothing where there is no 2D canvas', async () => {
    systemPrefersReducedMotion(false)
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null)
    vi.resetModules()
    const effects = await import('./effects')
    const { default: fresh } = await import('canvas-confetti')
    effects.burstVictory()
    effects.burstGold(3, { x: 0.5, y: 0.5 })
    expect(fresh.create).not.toHaveBeenCalled()
  })

  it('bursts gold confetti for a big hand win, growing with the tier', () => {
    systemPrefersReducedMotion(false)
    burstGold(2, { x: 0.7, y: 0.8 })
    const small = fire.mock.lastCall?.[0] as { particleCount: number; colors: string[] }
    burstGold(3, { x: 0.7, y: 0.8 })
    const large = fire.mock.lastCall?.[0] as { particleCount: number }
    expect(small.colors).toEqual(['#ffc000', '#f3dd92', '#fff1b8', '#d4af37'])
    expect(large.particleCount).toBeGreaterThan(small.particleCount)
  })

  it('stays still when the system asks for reduced motion', () => {
    systemPrefersReducedMotion(true)
    burstVictory()
    burstChaos()
    expect(fire).not.toHaveBeenCalled()
  })

  it('stays still when the account setting asks for reduced motion', () => {
    systemPrefersReducedMotion(false)
    setUserReducedMotion(true)
    burstVictory()
    expect(fire).not.toHaveBeenCalled()
  })
})
