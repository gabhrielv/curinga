import { describe, expect, it, vi } from 'vitest'
import { Renderer } from './Renderer'

describe('Renderer', () => {
  // Bug found while playing (18/10/2026): React's StrictMode mounts the table twice on the same
  // canvas; the first dispose lost the WebGL context, the second renderer could not draw, and the
  // table fell back to the flat board with "Preparando a mesa" stuck over it.
  it('leaves the canvas its WebGL context when it stops', () => {
    const getExtension = vi.fn(() => ({ loseContext: vi.fn() }))
    const r = Object.create(Renderer.prototype) as Renderer
    Object.assign(r, { gl: { getExtension }, targets: {} })
    r.dispose()
    expect(getExtension).not.toHaveBeenCalledWith('WEBGL_lose_context')
  })

  it('says so when the browser has no WebGL2 (the table falls back to the flat board)', () => {
    expect(() => new Renderer(document.createElement('canvas'))).toThrow('webgl2')
  })

  // Bug found while testing (18/10/2026): without a GPU the browser draws WebGL on the CPU
  // (SwiftShader); every frame took seconds and the table froze. It must take the flat board then.
  it('refuses a WebGL drawn in software, so the table falls back to the flat board', () => {
    const canvas = document.createElement('canvas')
    const getContext = vi.spyOn(canvas, 'getContext').mockReturnValue(null)
    expect(() => new Renderer(canvas)).toThrow('webgl2')
    expect(getContext).toHaveBeenCalledWith('webgl2', expect.objectContaining({ failIfMajorPerformanceCaveat: true }))
  })
})
