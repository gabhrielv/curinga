import { afterEach, describe, expect, it } from 'vitest'
import { flyChips, Timeline } from './effects'
import { ring, sparks, stampOn, stampOver } from './ladder'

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
