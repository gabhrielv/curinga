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
})
