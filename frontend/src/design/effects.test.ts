import { afterEach, describe, expect, it, vi } from 'vitest'
import { burstChaos, burstVictory } from './effects'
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
  afterEach(() => {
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
