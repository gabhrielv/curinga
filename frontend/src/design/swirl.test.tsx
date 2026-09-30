import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SwirlBackground } from './SwirlBackground'
import { parseHexColor, readSwirlPalette, startSwirl } from './swirl'

describe('swirl', () => {
  afterEach(() => vi.restoreAllMocks())

  it('parses #rrggbb into 0..1 channels', () => {
    expect(parseHexColor('#ff8000')).toEqual([1, 128 / 255, 0])
    expect(parseHexColor(' #FFFFFF ')).toEqual([1, 1, 1])
  })

  it('rejects anything that is not #rrggbb', () => {
    expect(parseHexColor('red')).toBeNull()
    expect(parseHexColor('#fff')).toBeNull()
    expect(parseHexColor('')).toBeNull()
  })

  it('reads the palette from the CSS variables, falling back to the approved colors', () => {
    const el = document.createElement('div')
    el.style.setProperty('--color-swirl-a', '#ffffff')
    document.body.append(el)
    const [a, b, c] = readSwirlPalette(el)
    expect(a).toEqual([1, 1, 1])
    expect(b).toEqual(parseHexColor('#0e3b2e'))
    expect(c).toEqual(parseHexColor('#3a1459'))
    el.remove()
  })

  it('reports that it cannot run without WebGL', () => {
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(null)
    expect(startSwirl(canvas, { still: false })).toBeNull()
  })

  it('renders a decorative, input-free background with a CSS fallback', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const { container } = render(<SwirlBackground />)
    const root = container.firstElementChild
    expect(root).toHaveAttribute('aria-hidden', 'true')
    expect(root?.className).toMatch(/pointer-events-none/)
    expect(container.querySelector('canvas')).toHaveAttribute('hidden')
  })
})
