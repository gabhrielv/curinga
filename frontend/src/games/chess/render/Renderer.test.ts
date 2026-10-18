import { describe, expect, it, vi } from 'vitest'
import { Renderer, type Sprite } from './Renderer'

/** A WebGL2 stand-in that counts the GPU objects alive by kind (Texture, Buffer, Program, Shader,
 * VertexArray, Framebuffer) and remembers the extensions asked for. */
function fakeGl() {
  const live = new Map<string, number>()
  const extensions: string[] = []
  const widths: number[] = [] // of every texture uploaded
  const gl = new Proxy({} as Record<string, unknown>, {
    get(_, key: string) {
      if (/^[A-Z]/.test(key)) return 1 // the enums
      if (key.startsWith('create')) {
        const kind = key.slice(6)
        return () => { live.set(kind, (live.get(kind) ?? 0) + 1); return { kind } }
      }
      if (key.startsWith('delete')) return (o: { kind: string } | null) => { if (o) live.set(o.kind, (live.get(o.kind) ?? 0) - 1) }
      if (key === 'getShaderParameter' || key === 'getProgramParameter') return () => true
      if (key === 'getExtension') return (name: string) => { extensions.push(name); return null }
      if (key === 'getParameter') return () => 4096
      if (key === 'texImage2D') return (...args: unknown[]) => { if (typeof args[3] === 'number') widths.push(args[3]) }
      return () => undefined
    },
  })
  return { gl: gl as unknown as WebGL2RenderingContext, live, extensions, widths }
}

const sprite = (t2: boolean): Sprite => ({
  type: 'clock', pose: 'stand', scale: 10, elev: 46, w: 1, h: 1, ax: 0, ay: 0,
  t0: new Uint8Array(4), t1: new Uint8Array(4), t2: t2 ? new Float32Array(4) : null,
})

describe('Renderer', () => {
  it('says so when the browser has no WebGL2, or would draw it in software (the table goes flat)', () => {
    // Bug found while testing (18/10/2026): without a GPU the browser drew WebGL on the CPU
    // (SwiftShader); every frame took seconds and the table froze.
    const canvas = document.createElement('canvas')
    const getContext = vi.spyOn(canvas, 'getContext').mockReturnValue(null)
    expect(() => new Renderer(canvas)).toThrow('webgl2')
    expect(getContext).toHaveBeenCalledWith('webgl2', expect.objectContaining({ failIfMajorPerformanceCaveat: true }))
  })

  // Found in review (18/10/2026): dispose only dropped its render targets; the programs, buffers and
  // textures stayed on the GPU, and StrictMode builds a second renderer on the same canvas.
  it('frees on the GPU everything it made, and leaves the canvas its context', () => {
    const { gl, live, extensions } = fakeGl()
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(gl)
    for (let mount = 0; mount < 2; mount++) { // StrictMode: mount, dispose, mount again on the same canvas
      const r = new Renderer(canvas)
      r.resize(800, 600)
      r.resize(400, 300)
      r.addSprite(sprite(true))
      r.texCanvas(document.createElement('canvas'))
      expect(live.get('Texture')).toBeGreaterThan(0)
      r.dispose()
      r.dispose() // twice is harmless
      expect([...live].filter(([, n]) => n !== 0)).toEqual([])
      r.resize(800, 600) // a disposed renderer makes nothing again
      expect(live.get('Texture')).toBe(0)
    }
    expect(extensions).not.toContain('WEBGL_lose_context')
  })

  it('keeps its render targets within what the GPU can hold', () => {
    const { gl, widths } = fakeGl()
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(gl)
    const r = new Renderer(canvas)
    widths.length = 0
    r.resize(100_000, 50)
    expect(widths.length).toBe(7)
    expect(Math.max(...widths)).toBe(4096) // MAX_TEXTURE_SIZE
  })
})
