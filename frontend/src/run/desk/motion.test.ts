import { gsap } from 'gsap'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setUserReducedMotion } from '../../design/motion'
import { deskTimeline, play, shake, slideIn, slideOut, stamp, write } from './motion'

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
