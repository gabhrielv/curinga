import { describe, expect, it, vi } from 'vitest'
import type { ArtSet } from './art'
import type { Frame } from './frame'
import { TableRenderer } from './Renderer'

/** A WebGL2 stand-in that counts the GPU objects alive by kind (Texture, Buffer, Program, Shader,
 * VertexArray, Framebuffer, Renderbuffer) and the draw calls; `lose()` drops every object, as a
 * real context loss does. */
function fakeGl() {
  const live = new Map<string, number>()
  let draws = 0
  const gl = new Proxy({} as Record<string, unknown>, {
    get(_, key: string) {
      if (/^[A-Z]/.test(key)) return 1 // the enums (FRAMEBUFFER_COMPLETE included)
      if (key.startsWith('create')) {
        const kind = key.slice(6)
        return () => { live.set(kind, (live.get(kind) ?? 0) + 1); return { kind } }
      }
      if (key.startsWith('delete')) return (o: { kind: string } | null) => { if (o) live.set(o.kind, (live.get(o.kind) ?? 0) - 1) }
      if (key.startsWith('draw')) return () => { draws++ }
      if (key === 'getShaderParameter' || key === 'getProgramParameter') return () => true
      if (key === 'checkFramebufferStatus') return () => 1
      if (key === 'getUniformLocation') return () => ({})
      if (key === 'getExtension') return () => null
      if (key === 'getParameter') return () => 4096
      if (key === 'isContextLost') return () => false
      return () => undefined
    },
  })
  const counts = () => Object.fromEntries([...live].filter(([, n]) => n !== 0))
  return { gl: gl as unknown as WebGL2RenderingContext, live, counts, draws: () => draws, lose: () => live.clear() }
}

/** Painted art without a 2D canvas: blank sources of the right kinds. */
const art = async (): Promise<ArtSet> => {
  const blank = () => document.createElement('canvas')
  return {
    cards: blank(), chips: blank(), labels: blank(),
    felt: { size: 4, data: new Uint8Array(64) }, leather: { size: 4, data: new Uint8Array(64) },
    chipColors: Array.from({ length: 5 }, () => [[0.5, 0.5, 0.5], [1, 1, 1]] as [number[], number[]]),
  }
}

const frame = (): Frame => ({
  time: 0,
  lamp: { x: 0, y: 7, z: 0.3, i: 1, cosOuter: 0.6, cosInner: 0.95, color: [1, 0.86, 0.66] },
  draws: [{ mesh: 'card', items: [{ p: [0, 0.01, 0], a: [0, 52, 0, 0] }] }],
  particles: [],
  post: { bloom: 0.14 },
})

async function ready(fake = fakeGl()) {
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(fake.gl as unknown as RenderingContext)
  const r = new TableRenderer(canvas, { art })
  await r.init()
  r.resize(800, 600, 1)
  r.setTable({ a: 5.5, b: 3.1, exp: 2 })
  return { r, canvas, fake }
}

describe('TableRenderer', () => {
  it('says so when the browser has no WebGL 2', () => {
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(null)
    expect(() => new TableRenderer(canvas, { art })).toThrow('webgl2')
  })

  it('frees every GPU object it made on dispose', async () => {
    const { r, fake } = await ready()
    r.frame(frame())
    r.stampTexture('Vitória')
    expect(Object.keys(fake.counts()).length).toBeGreaterThan(0)
    r.dispose()
    expect(fake.counts()).toEqual({})
  })

  it('rebuilds every GPU object after the context comes back', async () => {
    const { r, canvas, fake } = await ready()
    r.stampTexture('All-in')
    const before = fake.counts()
    // the browser drops the context: everything on the GPU is gone, and drawing must wait
    fake.lose()
    const lost = new Event('webglcontextlost', { cancelable: true })
    canvas.dispatchEvent(lost)
    expect(lost.defaultPrevented).toBe(true)
    const drawn = fake.draws()
    expect(() => r.frame(frame())).not.toThrow()
    expect(fake.draws()).toBe(drawn)
    // it comes back: the same objects again, the stamp included, and frames draw
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(fake.counts()).toEqual(before)
    r.frame(frame())
    expect(fake.draws()).toBeGreaterThan(drawn)
  })

  it('maps a world point to the screen and back', async () => {
    const { r } = await ready()
    for (const elev of [45, 62]) {
      Object.assign(r.camera, { cx: 0.4, cy: -0.7, scale: 93, elev })
      for (const [x, z] of [[0, 0], [2.5, -1.2], [-4.1, 2.8]] as const) {
        const [px, py] = r.toScreen(x, 0, z)
        const [wx, wy, wz] = r.toWorld(px, py, 0)
        expect(wx).toBeCloseTo(x, 6)
        expect(wy).toBe(0)
        expect(wz).toBeCloseTo(z, 6)
      }
    }
  })
})
