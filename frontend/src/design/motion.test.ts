import { afterEach, describe, expect, it } from 'vitest'
import { prefersReducedMotion, setUserReducedMotion } from './motion'

describe('account reduced-motion setting', () => {
  afterEach(() => setUserReducedMotion(null))

  it('also reaches CSS animations through <html data-reduced-motion>', () => {
    setUserReducedMotion(true)
    expect(document.documentElement).toHaveAttribute('data-reduced-motion')
    expect(prefersReducedMotion()).toBe(true)
    setUserReducedMotion(null)
    expect(document.documentElement).not.toHaveAttribute('data-reduced-motion')
  })
})
