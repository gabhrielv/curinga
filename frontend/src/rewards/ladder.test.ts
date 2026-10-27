import { afterEach, describe, expect, it, vi } from 'vitest'
import { tick } from '../audio/sfx'
import { flyChips, Timeline } from './effects'
import { cardFan, cascade, ladderSpots, ring, slams, sparks, stampOn, stampOver } from './ladder'

vi.mock('../audio/sfx', async (load) => ({ ...await load<typeof import('../audio/sfx')>(), tick: vi.fn() }))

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

describe('the ladder\'s impacts', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.mocked(tick).mockReset()
    document.body.replaceChildren()
  })

  // Each card ticks as it lands. The run starts at 0 on a fake clock, so the ticks' times are the landings.
  const landings = (play: (tl: Timeline, cards: Element[]) => void, n: number): number[] => {
    vi.useFakeTimers({ now: 0 })
    const times: number[] = []
    vi.mocked(tick).mockImplementation(() => { times.push(Date.now()) })
    const tl = new Timeline()
    play(tl, Array.from({ length: n }, () => document.body.appendChild(document.createElement('span'))))
    vi.advanceTimersByTime(3000)
    tl.cancel()
    return times
  }

  it('land each blow of a trips as its card arrives (pá, pá, PÁ), not later by the card\'s own start', () => {
    // A card leaves 250 + 400 i ms in and flies 320 ms.
    expect(landings((tl, cards) => slams(tl, cards, [], { x: 600, y: 200 }, null, 0, 5000), 3)).toEqual([570, 970, 1370])
  })

  it('land each card of a straight as it arrives', () => {
    // A card leaves 250 + 110 i ms in and flies 300 ms.
    expect(landings((tl, cards) => cascade(tl, cards, [], { x: 600, y: 200 }, null, 0, 5000), 5)).toEqual([550, 660, 770, 880, 990])
  })

  it('light each card of the fan as it arrives', () => {
    // A card leaves 250 + 90 i ms in and flies 420 ms.
    expect(landings((tl, cards) => cardFan(tl, cards, [], { x: 600, y: 200 }, null, false, 0, 5000), 5)).toEqual([670, 760, 850, 940, 1030])
  })
})

describe('the fan of a rare win', () => {
  afterEach(() => {
    vi.useRealTimers()
    document.body.replaceChildren()
  })

  // Five table cards; the first is a board card marked as somebody's wild.
  const table = () => ['7H', 'QH', 'QC', '7C', '2S'].map((code, i) => {
    const card = document.body.appendChild(document.createElement('span'))
    card.setAttribute('data-card', code)
    const face = card.appendChild(document.createElement('span'))
    face.setAttribute('aria-label', i === 0 ? '7 de copas, curinga' : code)
    return card
  })
  // The first card lands 670 ms in (250 + 420), the second only at 760.
  const sparksAtFirstLanding = (wild: string | null) => {
    vi.useFakeTimers()
    cardFan(new Timeline(), table(), [], { x: 600, y: 200 }, null, false, 0, 5000, 1, undefined, wild)
    vi.advanceTimersByTime(700)
    return document.querySelectorAll('.reward-spark').length
  }

  it('sparks in mint on my own wild only, never on another seat’s', () => {
    expect(sparksAtFirstLanding('7H')).toBe(18)
    document.body.replaceChildren()
    expect(sparksAtFirstLanding('2S')).toBe(0) // 7H is somebody's wild, not mine
    document.body.replaceChildren()
    expect(sparksAtFirstLanding(null)).toBe(0)
  })
})

describe('reward effects', () => {
  afterEach(() => document.body.replaceChildren())

  it('fly Valor chips to the balance, as on the felt', () => {
    const tl = new Timeline()
    const target = document.createElement('div')
    document.body.appendChild(target)
    flyChips(tl, target, target, 3, 0)
    const drawn = [...document.querySelectorAll('.reward-chip use')].map((u) => u.getAttribute('href'))
    expect(drawn).toHaveLength(3)
    expect(drawn.every((href) => /^#chip-\d+$/.test(href ?? ''))).toBe(true)
    tl.cancel()
  })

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

describe('the ladder\'s clones', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.replaceChildren()
  })

  it('copies a hero card as a node, never as parsed markup, so CSP style-src self keeps its inline styles', () => {
    vi.useFakeTimers()
    const parsed = vi.spyOn(Element.prototype, 'innerHTML', 'set')
    const card = document.body.appendChild(document.createElement('span'))
    card.setAttribute('data-card-key', '12:board-0')
    card.style.setProperty('--tilt', '3deg')
    const tl = new Timeline()
    cascade(tl, [card], [], { x: 600, y: 200 }, null, 0, 5000)
    vi.advanceTimersByTime(300)
    const clone = document.querySelector<HTMLElement>('.reward-clone [data-card-key="12:board-0"]')
    expect(clone).not.toBeNull()
    expect(clone!.style.getPropertyValue('--tilt')).toBe('3deg')
    expect(parsed).not.toHaveBeenCalledWith(expect.stringContaining('data-card-key'))
    tl.cancel()
  })
})
