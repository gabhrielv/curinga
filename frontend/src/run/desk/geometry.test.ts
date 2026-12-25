import { describe, expect, it } from 'vitest'
import type { RunView } from '../../net/protocol'
import fixtures from '../dev/fixtures.json'
import { layoutDesk, nextStops, placeSeals, reachable, sealRows, stopAt, wayOf } from './geometry'

const map = fixtures.views.map as unknown as RunView
const deals = (count: number, loose = 0) => Array.from({ length: count }, (_, i) => ({
  uid: i + 1, benefit: 'tip', price: null, style: i >= count - loose ? 'aside' : null, bought: false, off: false, break_cost: 0,
}))
const desk = (changes: Partial<RunView>) => ({ ...map, ...changes }) as RunView

const SCREENS = [[390, 633], [390, 844], [360, 640], [430, 900]] as const

describe('the desk on a phone', () => {
  it.each(SCREENS)('keeps the ledger, the map and the seals apart at %i × %i', (width, height) => {
    const at = layoutDesk(width, height, false)
    expect(at.book.top + at.book.height).toBeLessThanOrEqual(height - at.band)
    expect(at.book.left + at.page.left + at.page.width).toBeLessThanOrEqual(width)
    expect(at.book.left + at.page.left).toBeGreaterThan(0)
  })

  it.each(SCREENS)('has every stop of the map on the page at %i × %i', (width, height) => {
    const { map: page } = layoutDesk(width, height, false)
    for (const stop of map.map) {
      const [x, y] = stopAt(page, stop)
      expect(x).toBeGreaterThan(14)
      expect(x).toBeLessThan(page.width - 14)
      expect(y).toBeGreaterThan(14)
      expect(y).toBeLessThan(page.height)
    }
  })

  it('puts a stop always in the same place, a little off the grid', () => {
    const { map: page } = layoutDesk(390, 633, false)
    const [first, second] = map.map as [RunView['map'][0], RunView['map'][0]]
    expect(stopAt(page, first)).toEqual(stopAt(page, first))
    expect(stopAt(page, first)[1]).not.toBe(stopAt(page, second)[1])
  })
})

describe('the seals', () => {
  const inside = (view: RunView, width: number, height: number) => {
    const { two } = sealRows(view)
    const at = layoutDesk(width, height, two)
    return { at, ...placeSeals(view, at) }
  }

  it.each(SCREENS)('fit twelve at %i × %i, each big enough for a thumb', (width, height) => {
    const { at, seals } = inside(desk({ slots: null, used: 12, deals: deals(12) }), width, height)
    expect(seals).toHaveLength(12)
    for (const seal of seals) {
      expect(seal.size).toBeGreaterThanOrEqual(44)
      expect(seal.left).toBeGreaterThanOrEqual(0)
      expect(seal.left + seal.size).toBeLessThanOrEqual(width)
      expect(seal.top + seal.size).toBeLessThanOrEqual(at.band)
    }
  })

  it('do not lie on each other', () => {
    const { seals } = inside(desk({ slots: null, used: 12, deals: deals(12) }), 360, 640)
    for (const [i, a] of seals.entries()) for (const b of seals.slice(i + 1)) {
      const apart = Math.hypot(a.left - b.left, a.top - b.top)
      expect(apart).toBeGreaterThan(a.size * 0.79) // the wax itself is that wide, its picture has a margin
    }
  })

  it('leave a hollow for each free slot, and none with a creditor who counts none', () => {
    expect(inside(desk({ slots: 5, used: 2, deals: deals(2) }), 390, 633).slots).toHaveLength(5)
    expect(inside(desk({ slots: null, used: 2, deals: deals(2) }), 390, 633).slots).toHaveLength(0)
  })

  it('lie loose at the right when off the books, without taking a slot', () => {
    const view = desk({ slots: 5, used: 5, deals: deals(6, 1) })
    const { seals, slots } = inside(view, 390, 633)
    expect(slots).toHaveLength(5)
    const loose = seals.at(-1)!
    for (const seal of seals.slice(0, -1)) expect(seal.left).toBeLessThan(loose.left)
    expect(Math.abs(loose.turn)).toBeGreaterThan(10)
  })

  it('go in two rows past seven', () => {
    expect(sealRows(desk({ slots: 7, used: 7, deals: deals(7) })).two).toBe(false)
    expect(sealRows(desk({ slots: 7, used: 7, deals: deals(8, 1) })).two).toBe(true)
    expect(sealRows(desk({ slots: null, used: 3, deals: deals(3) })).two).toBe(false)
  })
})

describe('the ways', () => {
  it('go on from where I stand, also while a paper is open', () => {
    expect(nextStops(map)).toEqual(new Set(map.open))
    const inside = desk({ path: ['1-0'], open: [], phase: 'fight' })
    expect(nextStops(inside)).toEqual(new Set(map.map.find((s) => s.id === '1-0')!.to))
  })

  it('reach the boss, and never a stop beside my way', () => {
    const on = desk({ path: ['1-0'], open: map.map.find((s) => s.id === '1-0')!.to })
    const can = reachable(on)
    expect(can.has('boss')).toBe(true)
    expect(can.has('1-1')).toBe(false)
  })

  it('are drawn from edge to edge of two stops', () => {
    expect(wayOf([0, 100], [0, 0], 20)).toMatch(/^M0\.0 80\.0Q.+ 0\.0 20\.0$/)
  })
})
