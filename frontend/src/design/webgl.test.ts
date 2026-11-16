import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => { vi.restoreAllMocks(); vi.resetModules() })

describe('hasWebGL2', () => {
  it('probes a throwaway canvas once, lets its context go, and keeps the answer', async () => {
    const lose = vi.fn()
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ getExtension: () => ({ loseContext: lose }) } as never)
    const { hasWebGL2 } = await import('./webgl')
    expect(hasWebGL2()).toBe(true)
    expect(hasWebGL2()).toBe(true)
    expect(getContext).toHaveBeenCalledTimes(1)
    expect(getContext).toHaveBeenCalledWith('webgl2')
    expect(lose).toHaveBeenCalledTimes(1)
  })

  it('says no where the browser has no WebGL 2, or the probe throws', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    expect((await import('./webgl')).hasWebGL2()).toBe(false)
    vi.resetModules()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => { throw new Error('blocked') })
    expect((await import('./webgl')).hasWebGL2()).toBe(false)
  })
})
