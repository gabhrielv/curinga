import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Timeline } from './effects'

describe('Timeline', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('forgets a step once it has run, so a table that lives all match holds nothing it is done with', () => {
    const tl = new Timeline()
    const run = vi.fn()
    tl.at(100, run)
    expect(tl.size).toBe(1)
    vi.advanceTimersByTime(100)
    expect(run).toHaveBeenCalledOnce()
    expect(tl.size).toBe(0)
  })

  it('forgets a cleanup that was withdrawn, and never runs it on cancel', () => {
    const tl = new Timeline()
    const cleanup = vi.fn()
    const kept = vi.fn()
    const withdraw = tl.onCancel(cleanup)
    tl.onCancel(kept)
    withdraw()
    expect(tl.size).toBe(1)
    tl.cancel()
    expect(cleanup).not.toHaveBeenCalled()
    expect(kept).toHaveBeenCalledOnce()
    expect(tl.size).toBe(0)
  })
})
