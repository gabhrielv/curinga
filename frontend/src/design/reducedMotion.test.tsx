import { render } from '@testing-library/react'
import { MotionConfig } from 'motion/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { ChipCount } from './ChipCount'
import { SwirlBackground } from './SwirlBackground'
import { startSwirl } from './swirl'

vi.mock('./swirl', () => ({ startSwirl: vi.fn(() => null) }))

// The operating system asks for reduced motion. Stubbed before anything reads it, because
// Motion reads the media query once per module instance.
beforeAll(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    // Both '(prefers-reduced-motion: reduce)' and Motion's boolean '(prefers-reduced-motion)'.
    matches: query.includes('prefers-reduced-motion') && !query.includes('no-preference'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }))
})

describe('reduced motion from the system, without any MotionConfig provider', () => {
  it('makes numbers jump straight to their new value', () => {
    const { container, rerender } = render(<ChipCount value={10} />)
    rerender(<ChipCount value={500} />)
    expect(container.querySelector('[aria-hidden="true"]')).toHaveTextContent('500')
  })

  it('draws the swirl as a single still frame', () => {
    render(<SwirlBackground />)
    expect(startSwirl).toHaveBeenLastCalledWith(expect.any(HTMLElement), expect.objectContaining({ still: true }))
  })

  it('cannot be overridden into motion by a provider', () => {
    render(<MotionConfig reducedMotion="never"><SwirlBackground /></MotionConfig>)
    expect(startSwirl).toHaveBeenLastCalledWith(expect.any(HTMLElement), expect.objectContaining({ still: true }))
  })
})
