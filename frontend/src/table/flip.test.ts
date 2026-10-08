import { describe, expect, it } from 'vitest'
import { flip } from './flip'

function card(down: boolean): HTMLElement {
  const el = document.createElement('span')
  el.className = down ? 'tc tc-down' : 'tc'
  el.innerHTML = '<span class="tc-in"></span>'
  return el
}

describe('flip', () => {
  it('shows the back until the card passes edge-on, then the face, whatever the browser does with 3D', () => {
    const el = card(false)
    const turn = flip(el, { toUp: true })
    expect(el).toHaveClass('tc-down') // starts face down
    turn.progress(0.3)
    expect(el).toHaveClass('tc-down')
    turn.progress(0.75)
    expect(el).not.toHaveClass('tc-down')
    turn.progress(1)
    expect(el).not.toHaveClass('tc-down')
    expect((el.firstElementChild as HTMLElement).style.transform).toBe('') // back to the stylesheet
  })

  it('turns a card face down too (my fold)', () => {
    const el = card(false)
    const turn = flip(el, { toUp: false, ms: 200 })
    expect(el).not.toHaveClass('tc-down')
    turn.progress(1)
    expect(el).toHaveClass('tc-down')
  })
})
