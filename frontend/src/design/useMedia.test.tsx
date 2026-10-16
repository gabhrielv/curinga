import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DESKTOP, useMedia } from './useMedia'

function Probe() {
  return <p>{useMedia(DESKTOP) ? 'desk' : 'phone'}</p>
}

describe('useMedia', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is false where matchMedia does not exist (jsdom, old browsers)', () => {
    render(<Probe />)
    expect(screen.getByText('phone')).toBeInTheDocument()
  })

  it('follows the query as the window crosses it', () => {
    const listeners = new Set<() => void>()
    const query = { matches: true, addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) }
    vi.stubGlobal('matchMedia', vi.fn(() => query))
    render(<Probe />)
    expect(window.matchMedia).toHaveBeenCalledWith('(min-width: 64rem)')
    expect(screen.getByText('desk')).toBeInTheDocument()
    act(() => {
      query.matches = false
      listeners.forEach((f) => f())
    })
    expect(screen.getByText('phone')).toBeInTheDocument()
  })

  it('subscribes once, however often the component renders', () => {
    const subscribe = vi.fn()
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: subscribe, removeEventListener: () => {} })))
    const { rerender } = render(<Probe />)
    rerender(<Probe />)
    rerender(<Probe />)
    expect(subscribe).toHaveBeenCalledOnce()
  })
})
