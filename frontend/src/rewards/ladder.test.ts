import { afterEach, describe, expect, it } from 'vitest'
import { flyChips, Timeline } from './effects'
import { ladderSpots, ring, sparks, stampOn, stampOver } from './ladder'

describe('ladderSpots', () => {
  const board = { left: 400, right: 800, top: 300, bottom: 400 }

  it('plays around the board on a phone, as before', () => {
    expect(ladderSpots(board, false)).toEqual({ hero: { x: 600, y: 350 }, nameTop: 410, valueTop: 474, scale: 1 })
  })

  it('plays above the board, larger, on the desktop: the heroes, then the name, the value where the pot lies', () => {
    const spots = ladderSpots(board, true)
    expect(spots).toEqual({ hero: { x: 600, y: 170 }, nameTop: 222, valueTop: 436, scale: 1.3 })
    // The fan's cards (62 px at the phone's scale, 86 px tall) stay clear of the name.
    expect(spots.hero.y + 96 * spots.scale - 112 * spots.scale + (86 * spots.scale) / 2).toBeLessThan(spots.nameTop)
  })
})

describe('reward effects', () => {
  afterEach(() => document.body.replaceChildren())

  it('draw inside one clipping layer, so a big effect near the edge never scrolls the page sideways', () => {
    const tl = new Timeline()
    const target = document.createElement('div')
    document.body.appendChild(target)
    sparks(tl, { x: 350, y: 20 }, 4, 170)
    ring(tl, { x: 355, y: 20 }, 4.6)
    stampOver(tl, { x: 340, y: 300 }, 'All-in', 64, 1500)
    stampOn(tl, target, 'All-in', 1300) // an opponent's plate near the right edge
    flyChips(tl, target, target, 3, 0)
    const layers = document.querySelectorAll('.reward-fx-layer')
    expect(layers).toHaveLength(1)
    const drawn = [...document.querySelectorAll('.reward-fx, .reward-chip')]
    expect(drawn.length).toBeGreaterThan(0)
    expect(drawn.every((el) => el.parentElement === layers[0])).toBe(true)
    tl.cancel()
    expect(document.querySelectorAll('.reward-fx, .reward-chip')).toHaveLength(0)
  })
})
