import { describe, expect, it, vi } from 'vitest'
import type { ArtSet } from './art'
import type { Frame } from './frame'
import { TableRenderer } from './Renderer'
import { FS_MESH } from './shaders'

/** A WebGL2 stand-in that counts the GPU objects alive by kind (Texture, Buffer, Program, Shader,
 * VertexArray, Framebuffer, Renderbuffer) and the draw calls; `lose()` drops every object, as a
 * real context loss does. */
function fakeGl() {
  const live = new Map<string, number>()
  let draws = 0
  /** The last value each uniform was given, by name. */
  const uniforms = new Map<string, unknown>()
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
      if (key === 'getUniformLocation') return (_p: unknown, name: string) => ({ name })
      if (/^uniform\d/.test(key)) return (loc: { name: string } | null, ...v: unknown[]) => { if (loc) uniforms.set(loc.name, v.length === 1 ? v[0] : v) }
      if (key === 'getExtension') return () => null
      if (key === 'getParameter') return () => 4096
      if (key === 'isContextLost') return () => false
      return () => undefined
    },
  })
  const counts = () => Object.fromEntries([...live].filter(([, n]) => n !== 0))
  return { gl: gl as unknown as WebGL2RenderingContext, live, counts, uniforms, draws: () => draws, lose: () => live.clear() }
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

  describe('a table where nothing moves', () => {
    /** The frames drawn when the loop asks for one at each of `times` (ms). */
    const drawnAt = async (times: number[], make: (i: number) => Frame, between: (r: TableRenderer, i: number) => void = () => {}) => {
      const { r, fake } = await ready()
      const now = vi.spyOn(performance, 'now')
      let drawn = 0
      times.forEach((ms, i) => {
        now.mockReturnValue(ms)
        between(r, i)
        const before = fake.draws()
        r.frame(make(i))
        if (fake.draws() > before) drawn++
      })
      now.mockRestore()
      return drawn
    }
    const second = Array.from({ length: 60 }, (_, i) => 1000 + (i * 1000) / 60)

    it('is drawn 20 times a second, not 60: only the haze and the shine of the brass go on', async () => {
      const drawn = await drawnAt(second, (i) => ({ ...frame(), time: i / 60 }))
      expect(drawn).toBeGreaterThanOrEqual(15)
      expect(drawn).toBeLessThanOrEqual(21)
    })

    it('is drawn at once when anything changes: a card, the lamp, a word, a burst of sparks', async () => {
      const slid = (i: number): Frame => ({ ...frame(), draws: [{ mesh: 'card', items: [{ p: [i * 0.01, 0.01, 0], a: [0, 52, 0, 0] }] }] })
      expect(await drawnAt(second, slid)).toBe(60)
      expect(await drawnAt(second, (i) => ({ ...frame(), lamp: { ...frame().lamp, i: 1 + i * 0.01 } }))).toBe(60)
      expect(await drawnAt(second, (i) => ({ ...frame(), draws: [{ ...frame().draws[0]!, stampK: i / 60 }] }))).toBe(60)
      expect(await drawnAt(second, () => ({ ...frame(), particles: [{ x: 0, y: 0, z: 0, size: 1, r: 1, g: 1, bb: 1, a: 1, kind: 1 }] }))).toBe(60)
    })

    it('is drawn at once when what the renderer itself holds changes: the camera, the print on the felt, the table', async () => {
      const close = [1000, 1002, 1004]
      const sheet = document.createElement('canvas')
      expect(await drawnAt(close, frame, (r, i) => { r.camera.shakeX = i * 0.5 })).toBe(3)
      expect(await drawnAt(close, frame, (r) => r.setPrint(sheet, [-1, -1, 2, 2], false))).toBe(3)
      expect(await drawnAt(close, frame, (r, i) => r.setTable({ a: 5 + i, b: 3, exp: 2 }))).toBe(3)
    })

    it('is drawn at once in a canvas that was just resized, which the browser wiped', async () => {
      const close = [1000, 1002, 1004]
      expect(await drawnAt(close, frame)).toBe(1)
      expect(await drawnAt(close, frame, (r, i) => r.resize(800 + i, 600, 1))).toBe(3)
    })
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

  it("draws the 21's wave objects: the coupe, the flag's staff and every phase of its cloth, the blade, the mirror", async () => {
    const { r, fake } = await ready()
    r.frame(frame())
    const base = fake.draws()
    const names = ['coupe', 'flagStaff', 'flagCloth0', 'flagCloth1', 'flagCloth2', 'flagCloth3', 'flagCloth4', 'flagCloth5', 'blade', 'mirror'] as const
    r.frame({ ...frame(), draws: [...frame().draws, ...names.map((mesh) => ({ mesh, items: [{ p: [0, 0, 0] as [number, number, number] }] }))] })
    // each one is a mesh of its own: one more draw call apiece
    expect(fake.draws() - base).toBeGreaterThanOrEqual(base + names.length)
  })

  it("draws the poker's wave objects: the Degrau's step, the Rede's net, the Mordaça's ribbon", async () => {
    const { r, fake } = await ready()
    r.frame(frame())
    const base = fake.draws()
    const names = ['step', 'net', 'ribbon'] as const
    r.frame({ ...frame(), draws: [...frame().draws, ...names.map((mesh) => ({ mesh, items: [{ p: [0, 0, 0] as [number, number, number] }] }))] })
    expect(fake.draws() - base).toBeGreaterThanOrEqual(base + names.length)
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

  describe("the felt's print", () => {
    const RECT: [number, number, number, number] = [-3.1, -5.7, 6.2, 11.4]
    const sheet = () => document.createElement('canvas')

    it('the print keeps the old texture while it burns, and frees both on dispose', async () => {
      const { r, fake } = await ready()
      const textures = () => fake.live.get('Texture') ?? 0
      const none = textures()
      r.setPrint(sheet(), RECT, false)
      expect(textures()).toBe(none + 1)
      r.printMix = 0.6
      r.setPrint(sheet(), RECT, true)
      // the old sheet stays on the GPU, and the burn starts from nothing
      expect(textures()).toBe(none + 2)
      expect(r.printMix).toBe(0)
      r.frame(frame())
      expect(textures()).toBe(none + 2)
      expect(fake.uniforms.get('uPrintMix')).toBe(0)
      // burned through: the old sheet goes with the first frame after it
      r.printMix = 1
      r.frame(frame())
      expect(textures()).toBe(none + 1)
      r.setPrint(sheet(), RECT, true)
      expect(textures()).toBe(none + 2)
      r.dispose()
      expect(fake.counts()).toEqual({})
    })

    it('a print set without burn frees the old one at once', async () => {
      const { r, fake } = await ready()
      const textures = () => fake.live.get('Texture') ?? 0
      r.setPrint(sheet(), RECT, false)
      const one = textures()
      r.setPrint(sheet(), RECT, false)
      expect(textures()).toBe(one)
      // and a burn cut short by a new sheet leaves only the new one
      r.setPrint(sheet(), RECT, true)
      r.setPrint(sheet(), RECT, false)
      expect(textures()).toBe(one)
      expect(r.printMix).toBe(1)
    })

    it('a table with no print draws none, and a printed one says where its sheet lies', async () => {
      const { r, fake } = await ready()
      r.frame(frame())
      expect(fake.uniforms.get('uPrintR')).toEqual([0, 0, 0, 0])
      r.setPrint(sheet(), RECT, false)
      r.frame(frame())
      expect(fake.uniforms.get('uPrintR')).toEqual(RECT)
    })

    it('the print is uploaded again after the context comes back, the burning one too', async () => {
      const { r, canvas, fake } = await ready()
      r.setPrint(sheet(), RECT, false)
      r.setPrint(sheet(), RECT, true)
      r.printMix = 0.4
      const before = fake.counts()
      fake.lose()
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
      canvas.dispatchEvent(new Event('webglcontextrestored'))
      expect(fake.counts()).toEqual(before)
      expect(r.printMix).toBe(0.4)
      r.dispose()
      expect(fake.counts()).toEqual({})
    })
  })

  it('tells the shader the rows of the chip atlas it was given, two when the art does not say', async () => {
    const { r, fake } = await ready()
    r.frame(frame())
    expect(fake.uniforms.get('uChipGrid')).toEqual([4, 2])
    r.dispose()
    const tall = fakeGl()
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(tall.gl as unknown as RenderingContext)
    const withTokens = new TableRenderer(canvas, { art: async () => ({ ...(await art()), chipRows: 4 }) })
    await withTokens.init()
    withTokens.resize(800, 600, 1)
    withTokens.setTable({ a: 3, b: 5.6, exp: 5 })
    withTokens.frame(frame())
    expect(tall.uniforms.get('uChipGrid')).toEqual([4, 4])
  })

  it('tells the shader the columns of the card atlas it was given, eight when the art does not say', async () => {
    const { r, fake } = await ready()
    r.frame(frame())
    expect(fake.uniforms.get('uCardGrid')).toEqual([8, 8])
    r.dispose()
    const wide = fakeGl()
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(wide.gl as unknown as RenderingContext)
    const twelve = new TableRenderer(canvas, { art: async () => ({ ...(await art()), cardCols: 12 }) })
    await twelve.init()
    twelve.resize(800, 600, 1)
    twelve.setTable({ a: 3, b: 5.6, exp: 5 })
    twelve.frame(frame())
    expect(wide.uniforms.get('uCardGrid')).toEqual([12, 8])
  })

  it("a game paints the label atlas with its own painter, and nothing happens without a 2D canvas", async () => {
    const labels = document.createElement('canvas')
    const ctx = { fake: true }
    const getContext = vi.spyOn(labels, 'getContext').mockReturnValue(ctx as unknown as RenderingContext)
    const fake = fakeGl()
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(fake.gl as unknown as RenderingContext)
    const r = new TableRenderer(canvas, { art: async () => ({ ...(await art()), labels }) })
    const seen: unknown[] = []
    // before the art is painted there is no atlas to paint on
    r.paintLabels((c) => seen.push(c))
    expect(seen).toEqual([])
    await r.init()
    r.paintLabels((c) => seen.push(c))
    expect(seen).toEqual([ctx])
    getContext.mockReturnValue(null)
    r.paintLabels((c) => seen.push(c))
    expect(seen).toHaveLength(1)
  })

  it('the top-down switch only changes uniforms', async () => {
    const { r, fake } = await ready()
    expect(r.topDown).toBe(false)
    r.frame(frame())
    const before = fake.counts()
    expect(fake.uniforms.get('uSpecK')).toBe(1)
    r.topDown = true
    r.frame(frame())
    // no other program, mesh or texture: the same shaders, told the camera looks straight down
    expect(fake.counts()).toEqual(before)
    expect(fake.uniforms.get('uSpecK')).toBe(0.35)
  })

  it("the card shader reads the atlas's grid, and frosts a face-down card's back only from above", () => {
    expect(FS_MESH).not.toMatch(/cell\(uCards[^)]*vec2\(8\./)   // no grid written in
    expect(FS_MESH).toContain('if (topDown && !front && vB.w > 0.) {')
  })

  it("the card shader frosts a face-down card's back for any camera with a burn above 1, and singes it off top-down", () => {
    // the Raio-X's glass: burn in (1, 2] mixes the glass in at burn - 1, so a face-up Coringa's burn never frosts its back
    expect(FS_MESH).toContain('if (!front && burn > 1.) {')
    expect(FS_MESH).toMatch(/burn - 1\.\)/)
    // the Queima's singed back: the 21's face-down cards (top-down) never singe
    expect(FS_MESH).toContain('if (!front && !topDown && burn < 0.) {')
  })

  it('the brass word turns mint with its first float and is struck through by its second', () => {
    expect(FS_MESH).toMatch(/vA\.y > 0\. && abs\(vUv\.y - 0\.5\) < 0\.03/)
    expect(FS_MESH).toMatch(/vec3\(0\.24, 1\.0, 0\.80\), vA\.x\)/)
  })
})
