import { gsap } from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TableMotion } from './runner'

// GSAP follows the real clock under fake timers: this plays every running tween to its end, as a browser would.
const finishTweens = () => gsap.globalTimeline.getChildren(false, true, true).forEach((t) => t.progress(1))
const texts = { tag: () => ({ text: '', tone: 'plain' as const }), amount: String }

function table(face: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = `<div data-reward="board"><span data-card-key="12:board-4" data-face="${face}" class="tc${face === 'back' ? ' tc-down' : ''}"><span class="tc-in"></span></span></div>`
  document.body.appendChild(root)
  return root
}

describe('TableMotion', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('deals a street face down and turns it up', () => {
    const root = table('9S')
    new TableMotion(root).play([{ at: 0, fx: 'street', key: '12:board-4', suspense: false }], texts, 0)
    vi.advanceTimersByTime(1200)
    finishTweens()
    expect(root.querySelector('[data-card-key]')).not.toHaveClass('tc-down')
  })

  it('leaves a card the staging still hides face down: an all-in run-out turns it itself', () => {
    const root = table('back')
    new TableMotion(root).play([{ at: 0, fx: 'street', key: '12:board-4', suspense: false }], texts, 0)
    vi.advanceTimersByTime(1200)
    finishTweens()
    expect(root.querySelector('[data-card-key]')).toHaveClass('tc-down')
  })

  it('lets nothing of a thrown card land after the table is gone: no dust, no sound', () => {
    const root = table('9S')
    const node = root.querySelector('[data-card-key]')!
    const motion = new TableMotion(root)
    motion.play([{ at: 0, fx: 'throw', key: '12:seat-1-0', card: { face: '9S', place: '', node, rect: { x: 50, y: 50, w: 40, h: 56 } }, seat: 1, order: 0, mine: false }], texts, 0)
    vi.advanceTimersByTime(10)
    motion.cancel()
    finishTweens()
    expect(document.querySelectorAll('.reward-fx-layer .tm-puff')).toHaveLength(0)
  })

  it('flies 2 to 4 chips for a call and 4 to 12 for a bet, each landing its share of the stack', () => {
    for (const [power, added, flown] of [['call', 10, 4], ['raise', 1, 4], ['heavy', 20, 12]] as const) {
      const root = document.createElement('div')
      root.innerHTML = `<section data-seat="1"></section><div data-bet-key="1">${'<span data-chip></span>'.repeat(added)}</div>`
      document.body.appendChild(root)
      const motion = new TableMotion(root)
      motion.play([{ at: 0, fx: 'chips', key: '1', from: 0, to: added, seat: 1, power, amount: 80 }], texts, 0)
      const coins = new Set<Element>()
      for (let t = 0; t < 2000; t += 20) {
        vi.advanceTimersByTime(20)
        document.querySelectorAll('.reward-fx-layer .tm-coin').forEach((coin) => coins.add(coin))
      }
      expect(coins.size).toBe(flown)
      expect([...root.querySelectorAll<HTMLElement>('[data-chip]')].every((chip) => chip.style.opacity === '')).toBe(true)
      motion.cancel()
      document.body.innerHTML = ''
    }
  })

  it('counts the pot up as a street is gathered into it, from the middle to the total', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div data-reward="pot" data-amount="370"><span data-reward="pile"><span data-chip></span><span data-chip></span></span><p>Pote 370</p></div>'
    document.body.appendChild(root)
    new TableMotion(root).play([{ at: 0, fx: 'pile', from: 0, to: 2, counted: 120 }], texts, 0)
    vi.advanceTimersByTime(10)
    expect(root.querySelector('p')).toHaveTextContent('Pote 250')
    finishTweens()
    expect(root.querySelector('p')).toHaveTextContent('Pote 370')
  })

  it('keeps a card that moves later where it was until its turn: my live hand waits in the bar while a new hand is shuffled', () => {
    const root = table('9S')
    const card = root.querySelector('[data-card-key]')!
    new TableMotion(root).play([{ at: 1100, fx: 'move', key: '12:board-4', from: { x: 300, y: 400, w: 40, h: 56 } }], texts, 0)
    // Out of sight where the bar drew it (under the bar), so nothing of the new hand shows before its deal.
    expect([gsap.getProperty(card, 'x'), gsap.getProperty(card, 'y')]).toEqual([300, 400])
    expect((card as HTMLElement).style.opacity).toBe('0')
    vi.advanceTimersByTime(1100)
    expect((card as HTMLElement).style.opacity).toBe('')
    finishTweens()
    expect([gsap.getProperty(card, 'x'), gsap.getProperty(card, 'y'), gsap.getProperty(card, 'scale')]).toEqual([0, 0, 1])
  })

  it('shows my hand\'s name on the felt only when my cards get there', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div data-place="felt"><span data-card-key="13:me-0" data-face="7S" class="tc"><span class="tc-in"></span></span></div><p data-reward="my-rank">Par</p>'
    document.body.appendChild(root)
    const name = root.querySelector<HTMLElement>('[data-reward="my-rank"]')!
    new TableMotion(root).play([{ at: 1100, fx: 'move', key: '13:me-0', from: { x: 300, y: 400, w: 40, h: 56 } }], texts, 0)
    expect(name.style.opacity).toBe('0')
    vi.advanceTimersByTime(1100)
    finishTweens() // the cards land
    finishTweens() // the name fades in
    expect(name.style.opacity).toBe('1')
  })

  it('settles a dealt card with a little wobble', () => {
    const root = table('9S')
    new TableMotion(root).play([{ at: 0, fx: 'deal', key: '12:board-4', down: false }], texts, 0)
    vi.advanceTimersByTime(10)
    finishTweens() // the card lands
    const card = root.querySelector('[data-card-key]')!
    expect(gsap.getTweensOf(card).some((t) => 'rotation' in t.vars)).toBe(true)
    finishTweens()
    expect(gsap.getTweensOf(card)).toHaveLength(0)
  })
})
