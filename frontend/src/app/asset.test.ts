import { afterEach, describe, expect, it, vi } from 'vitest'
import { figureOf } from '../games/chess/cards/deck'
import { stopOf } from '../run/art'
import { asset } from './asset'

describe('the address of a file of the site', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('begins where the site does', () => {
    expect(asset('sfx/chip.mp3')).toBe('/sfx/chip.mp3')
    vi.stubEnv('BASE_URL', '/curinga/')
    expect(asset('sfx/chip.mp3')).toBe('/curinga/sfx/chip.mp3')
    expect(figureOf('chess.lava')).toBe('/curinga/cards/chess/lava.webp')
    expect(stopOf('shop')).toBe('/curinga/run/stop-shop.webp')
  })
})
