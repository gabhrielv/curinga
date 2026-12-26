import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** An image that answers at once: it loads, or it is one of the broken ones. */
class FakeImage {
  static asked: string[] = []
  static broken = new Set<string>()
  src = ''
  async decode(): Promise<void> {
    FakeImage.asked.push(this.src)
    if (FakeImage.broken.has(this.src)) throw new Error('no picture')
  }
}

describe('loadArt', () => {
  let loadArt: typeof import('./art').loadArt, artNow: typeof import('./art').artNow
  beforeEach(async () => {
    FakeImage.asked = []
    FakeImage.broken.clear()
    vi.stubGlobal('Image', FakeImage)
    vi.resetModules()
    ;({ loadArt, artNow } = await import('./art'))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('brings the desk of one creditor and never another one', async () => {
    const art = await loadArt('banco')
    expect(art).toMatchObject({ desk: '/run/desk-banco.webp', pen: '/run/pen-banco.webp' })
    expect(FakeImage.asked).toContain('/run/book-banco.webp')
    expect(FakeImage.asked.filter((url) => /casa|sociedade|agiota/.test(url))).toEqual([])
  })

  it('asks for the wide desk and the left page only when the ledger lies open', async () => {
    await loadArt('casa')
    expect(FakeImage.asked.filter((url) => /deskw|bookl/.test(url))).toEqual([])
    const wide = await loadArt('casa', true)
    expect(wide).toMatchObject({ desk: '/run/deskw-casa.webp', left: '/run/bookl-casa.webp' })
  })

  it('brings each picture once', async () => {
    await Promise.all([loadArt('casa'), loadArt('casa')])
    await loadArt('casa', true)
    expect(new Set(FakeImage.asked).size).toBe(FakeImage.asked.length)
  })

  it('has a desk that was here before at once', async () => {
    expect(artNow('casa')).toBeNull()
    const art = await loadArt('casa')
    expect(artNow('casa')).toEqual(art)
    expect([artNow('banco'), artNow('casa', true)]).toEqual([null, null])
  })

  it('goes on without a picture that does not come, and asks for it again the next time', async () => {
    FakeImage.broken.add('/run/pen-casa.webp')
    await expect(loadArt('casa')).resolves.toMatchObject({ desk: '/run/desk-casa.webp' })
    FakeImage.broken.clear()
    FakeImage.asked = []
    await loadArt('casa')
    expect(FakeImage.asked).toEqual(['/run/pen-casa.webp'])
  })
})
