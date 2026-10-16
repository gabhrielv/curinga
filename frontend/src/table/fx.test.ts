import { gsap } from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Timeline } from '../rewards/effects'
import { callout, coins, ghost, puff, sparks, spawn } from './fx'

const layer = () => document.querySelector('.reward-fx-layer')!

describe('table fx', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('draws every effect in the clipping layer and removes it when its time is up', () => {
    const tl = new Timeline()
    spawn(tl, 'tm-ripple', { x: 10, y: 20 }, 300)
    expect(layer().querySelectorAll('.tm-ripple')).toHaveLength(1)
    expect(layer().querySelector('.tm-ripple')).toHaveAttribute('aria-hidden', 'true')
    vi.advanceTimersByTime(300)
    expect(layer().querySelectorAll('.tm-ripple')).toHaveLength(0)
  })

  it('leaves nothing in its timeline once an effect is gone', () => {
    const tl = new Timeline()
    spawn(tl, 'tm-ripple', { x: 10, y: 20 }, 300)
    coins(tl, { x: 0, y: 0 }, { x: 100, y: 0 }, 3, { arc: 50, ms: 500, stagger: 70 })
    vi.advanceTimersByTime(1000)
    expect(tl.size).toBe(0)
  })

  it('flies chips one after the other and lands each in turn', () => {
    const tl = new Timeline()
    const landed: number[] = []
    const end = coins(tl, { x: 0, y: 0 }, { x: 100, y: 0 }, 3, { arc: 50, ms: 500, stagger: 70, land: (i) => landed.push(i) })
    expect(end).toBe(640)
    vi.advanceTimersByTime(1)
    expect(layer().querySelectorAll('.tm-coin')).toHaveLength(1)
    vi.advanceTimersByTime(140)
    expect(layer().querySelectorAll('.tm-coin')).toHaveLength(3)
    vi.advanceTimersByTime(500)
    expect(landed).toEqual([0, 1, 2])
    vi.advanceTimersByTime(100)
    expect(layer().querySelectorAll('.tm-coin')).toHaveLength(0)
  })

  it('flies Valor chips, the values it is given in turn, or a mix', () => {
    const tl = new Timeline()
    coins(tl, { x: 0, y: 0 }, { x: 100, y: 0 }, 2, { arc: 50, ms: 500, stagger: 10, values: [500, 100] })
    coins(tl, { x: 0, y: 0 }, { x: 100, y: 0 }, 1, { arc: 50, ms: 500, stagger: 10, delay: 100 })
    const drawn = () => [...layer().querySelectorAll('.tm-coin use')].map((u) => u.getAttribute('href'))
    vi.advanceTimersByTime(30)
    expect(drawn()).toEqual(['#chip-500-lite', '#chip-100-lite'])
    vi.advanceTimersByTime(100)
    expect(drawn()[2]).toMatch(/^#chip-\d+-lite$/)
  })

  it('cancels everything at once', () => {
    const tl = new Timeline()
    coins(tl, { x: 0, y: 0 }, { x: 100, y: 0 }, 4, { arc: 50, ms: 500, stagger: 10 })
    vi.advanceTimersByTime(50)
    tl.cancel()
    expect(layer().children).toHaveLength(0)
  })

  it('puts a callout over a point in its tone, still when asked', () => {
    const tl = new Timeline()
    callout(tl, { x: 50, y: 50 }, 'Aumentou para 80', 'gold', 1400)
    callout(tl, { x: 90, y: 50 }, 'Passou', 'plain', 1400, true)
    const [gold, plain] = layer().querySelectorAll('.tm-tag')
    expect(gold).toHaveTextContent('Aumentou para 80')
    expect(gold).toHaveClass('tm-tag-gold')
    expect(plain).toHaveClass('tm-tag-plain')
    vi.advanceTimersByTime(1800)
    expect(layer().querySelector('.tm-tag')).toBeNull()
  })

  it('replays a node the table dropped, where it was, without its layout classes moving it', () => {
    const tl = new Timeline()
    const card = document.createElement('span')
    card.className = 'absolute -translate-x-1/2'
    card.style.left = '40%'
    const holder = ghost(tl, card, { x: 200, y: 120, w: 40, h: 56 }, 900)
    expect(holder.parentElement).toBe(layer())
    expect(holder.style.width).toBe('40px')
    expect(card.parentElement).toBe(holder)
    expect(card.style.position).toBe('static')
    expect(card.style.left).toBe('auto')
    vi.advanceTimersByTime(900)
    expect(holder.isConnected).toBe(false)
  })

  it('replays a copy of a node the page still shows, and never takes that node from its place', () => {
    // A node still in the document belongs to React: moving it away breaks React's next removal.
    const tl = new Timeline()
    const seat = document.createElement('div')
    const bet = document.createElement('div')
    bet.style.left = '40%'
    bet.textContent = '80'
    seat.appendChild(bet)
    document.body.appendChild(seat)
    const holder = ghost(tl, bet, { x: 200, y: 120, w: 40, h: 20 }, 900)
    expect(holder.textContent).toBe('80')
    expect(holder.firstElementChild).not.toBe(bet)
    expect(bet.parentElement).toBe(seat)
    expect(bet.style.left).toBe('40%')
    vi.advanceTimersByTime(900)
    expect(bet.parentElement).toBe(seat)
    seat.remove()
  })

  it('throws half the particles on a phone', () => {
    const tl = new Timeline()
    vi.stubGlobal('innerWidth', 1280)
    sparks(tl, { x: 50, y: 50 }, 10)
    expect(layer().querySelectorAll('.tm-spark')).toHaveLength(10)
    tl.cancel()
    vi.stubGlobal('innerWidth', 360)
    sparks(tl, { x: 50, y: 50 }, 10)
    expect(layer().querySelectorAll('.tm-spark')).toHaveLength(5)
  })

  it('never has more than 60 particles on the desktop at once, nor 30 on a phone (spec §11)', () => {
    const tl = new Timeline()
    const live = () => layer().querySelectorAll('.tm-spark, .tm-puff').length
    vi.stubGlobal('innerWidth', 1280)
    sparks(tl, { x: 50, y: 50 }, 40)
    sparks(tl, { x: 90, y: 50 }, 40) // two winners' showers at once
    puff(tl, { x: 90, y: 50 }, 8)
    expect(live()).toBe(60)
    vi.advanceTimersByTime(1000) // they fall and go
    expect(live()).toBe(0)
    sparks(tl, { x: 50, y: 50 }, 10)
    expect(live()).toBe(10) // the budget is free again
    tl.cancel()
    vi.stubGlobal('innerWidth', 360)
    sparks(tl, { x: 50, y: 50 }, 40)
    sparks(tl, { x: 90, y: 50 }, 40)
    expect(live()).toBe(30)
  })

  it('keeps a pill whole on the screen when its seat sits at the edge', () => {
    vi.stubGlobal('innerWidth', 360)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120)
    const tl = new Timeline()
    const left = callout(tl, { x: 10, y: 50 }, 'Pagou 80', 'plain', 1400, true)
    const right = callout(tl, { x: 355, y: 50 }, 'Pagou 80', 'plain', 1400, true)
    const middle = callout(tl, { x: 180, y: 50 }, 'Pagou 80', 'plain', 1400, true)
    expect(gsap.getProperty(left, 'x')).toBe(66)
    expect(gsap.getProperty(right, 'x')).toBe(294)
    expect(gsap.getProperty(middle, 'x')).toBe(180)
  })
})
