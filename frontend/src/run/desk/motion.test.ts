import { gsap } from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../../design/motion'
import { deskTimeline, play, shake, slideIn, slideOut, staged, stamp, write } from './motion'

const box = (text = '') => { const node = document.createElement('div'); node.textContent = text; document.body.append(node); return node }
const running = () => gsap.globalTimeline.getChildren(false).filter((t) => !t.paused() && t.progress() < 1)

afterEach(() => { setUserReducedMotion(null); gsap.globalTimeline.clear(); document.body.replaceChildren() })

describe('with reduced motion', () => {
  beforeEach(() => setUserReducedMotion(true))

  it('a timeline is over as soon as it is played, and says so', async () => {
    const node = box(), said: string[] = []
    await play(deskTimeline().to(node, { x: 90, duration: 3 }).call(() => { said.push('there') }))
    expect(gsap.getProperty(node, 'x')).toBe(90)
    expect(said).toEqual(['there'])
    expect(running()).toEqual([])
  })

  it('no tween runs: papers, stamps and sums are where they end', async () => {
    const paper = box(), mark = box(), sum = box('12.000'), pen = box()
    await slideIn(paper, 600)
    expect(gsap.getProperty(paper, 'y')).toBe(0)
    expect(running()).toEqual([])
    await stamp(mark)
    expect(gsap.getProperty(mark, 'opacity')).toBe(1)
    await write(sum, '27.000', { pen, host: document.body })
    expect(sum.textContent).toBe('27.000')
    shake(paper, 7)
    expect(running()).toEqual([])
    await slideOut(paper, 600)
    expect(running()).toEqual([])
  })
})

describe('with full motion', () => {
  beforeEach(() => setUserReducedMotion(false))

  it('a sum is struck through and written over, and only the new one is read', () => {
    const sum = box('12.000')
    void write(sum, '27.000', { host: document.body })
    expect(running().length).toBeGreaterThan(0)
    const [old, now] = [...sum.children] as [HTMLElement, HTMLElement]
    expect(old.textContent).toBe('12.000')
    expect(old).toHaveAttribute('aria-hidden', 'true')
    expect(now.textContent).toBe('27.000')
  })

  it('a second sum written over the first ends on the last one', async () => {
    const sum = box('1')
    void write(sum, '2', { host: document.body })
    setUserReducedMotion(true)
    await write(sum, '3', { host: document.body })
    expect(sum.textContent).toBe('3')
  })

  it('writing the same sum moves nothing', async () => {
    const sum = box('nada')
    await write(sum, 'nada', { host: document.body })
    expect(sum.children).toHaveLength(0)
  })
})

describe('a staging', () => {
  const long = (said: string[], word: string) => deskTimeline().to({}, { duration: 30 }).call(() => { said.push(word) })
  const tap = () => window.dispatchEvent(new Event('pointerdown'))
  const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }

  it('a tap takes it to its end, every step told in order', async () => {
    setUserReducedMotion(false)
    const said: string[] = []
    staged(async (on) => {
      await on.play(long(said, 'first'))
      await on.wait(20)
      await on.play(long(said, 'second'))
      await on.read(20)
      said.push('end')
    })
    await settle()
    expect(said).toEqual([])
    tap()
    await settle()
    expect(said).toEqual(['first', 'second', 'end'])
    expect(running()).toEqual([])
  })

  it('the tap that hurries it presses nothing, and the next one does', async () => {
    setUserReducedMotion(false)
    const pressed = vi.fn(), plate = document.body.appendChild(document.createElement('button'))
    plate.addEventListener('click', pressed)
    staged((on) => on.wait(20))
    tap()
    plate.click()
    expect(pressed).not.toHaveBeenCalled()
    await settle()
    tap()
    plate.click()
    expect(pressed).toHaveBeenCalledOnce()
  })

  it('stopped, it tells nothing more and hears no more taps', async () => {
    setUserReducedMotion(false)
    const said: string[] = []
    const stop = staged(async (on) => { await on.play(long(said, 'first')); said.push('end') })
    await settle()
    stop()
    tap()
    await settle()
    expect(said).toEqual([])
    expect(running()).toEqual([])
  })

  it('stopped right after a step that took no time, it goes no further', async () => {
    setUserReducedMotion(true)
    const said: string[] = []
    const stop = staged(async (on) => { await on.play(long(said, 'first')); said.push('end') })
    stop()
    await settle()
    expect(said).toEqual(['first'])
  })

  it('with reduced motion only the time to read is left', async () => {
    setUserReducedMotion(true)
    const said: string[] = []
    staged(async (on) => {
      await on.play(long(said, 'first'))
      await on.wait(20)
      said.push('waited')
      await on.read(20)
      said.push('read')
    })
    await settle()
    expect(said).toEqual(['first', 'waited'])
    tap()
    await settle()
    expect(said).toEqual(['first', 'waited', 'read'])
  })
})
