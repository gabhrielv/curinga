import { afterEach, describe, expect, it, vi } from 'vitest'
import { flyChips, Timeline } from './effects'
import { cascade, ladderSpots, ring, sparks, stampOn, stampOver } from './ladder'

describe('ladderSpots', () => {
  const board = { left: 400, right: 800, top: 300, bottom: 400 }

  it('plays around the board on a phone, as before', () => {
    expect(ladderSpots(board, false)).toEqual({ hero: { x: 600, y: 350 }, nameTop: 410, valueTop: 474, scale: 1,
      spacing: { pair: 64, cascade: 50, fanDrop: 96, fanRadius: 112 } })
  })

  it('plays above the board, larger, on the desktop, where spec §6 draws it: the heroes, the name, the value where the pot lies', () => {
    const spots = ladderSpots(board, true)
    // On the 900 px reference the board's top is at 412: the row lands at y ≈ 230, the name at ≈ 330.
    expect(spots).toEqual({ hero: { x: 600, y: 118 }, nameTop: 218, valueTop: 436, scale: 1.3,
      spacing: { pair: 82, cascade: 70, fanDrop: 150, fanRadius: 150 } })
    // The fan (its middle card on the row, the outer ones lower) stays clear of the name: cards are 86 px tall at the phone's scale.
    const outer = spots.hero.y + spots.spacing.fanDrop - spots.spacing.fanRadius * Math.cos(Math.PI / 6)
    expect(outer + (86 * spots.scale) / 2).toBeLessThan(spots.nameTop)
  })
})

describe('the ladder\'s heroes', () => {
  afterEach(() => {
    vi.useRealTimers()
    document.body.replaceChildren()
  })

  it('lays a straight out at the cascade step it is given', () => {
    vi.useFakeTimers()
    const tl = new Timeline()
    const cards = Array.from({ length: 5 }, () => document.body.appendChild(document.createElement('span')))
    cascade(tl, cards, [], { x: 600, y: 200 }, null, 0, 5000, 1.3, { pair: 82, cascade: 70, fanDrop: 150, fanRadius: 150 })
    const lefts = new Set<number>()
    for (let t = 0; t < 2500; t += 50) {
      vi.advanceTimersByTime(50)
      document.querySelectorAll<HTMLElement>('.reward-ring').forEach((r) => lefts.add(parseFloat(r.style.left)))
    }
    expect([...lefts]).toEqual([460, 530, 600, 670, 740])
    tl.cancel()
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
