import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SwirlBackground } from './SwirlBackground'
import { parseHexColor, readSwirlPalette, startSwirl } from './swirl'

function withoutWebgl() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
}

/** A WebGL context that accepts every call and records the ones that free resources. */
function withFakeWebgl() {
  const spies = { deleteProgram: vi.fn(), deleteBuffer: vi.fn(), deleteShader: vi.fn(), loseContext: vi.fn() }
  const known: Record<string, unknown> = {
    ...spies,
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    createShader: () => ({}),
    createProgram: () => ({}),
    createBuffer: () => ({}),
    getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext: spies.loseContext } : null),
  }
  const gl = new Proxy(known, {
    get: (target, key) => (typeof key === 'string' && key in target ? target[key] : key === String(key).toUpperCase() ? 0 : () => undefined),
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl as never)
  return spies
}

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

  it('reports that it cannot run without WebGL and leaves no canvas behind', () => {
    withoutWebgl()
    const host = document.createElement('div')
    expect(startSwirl(host, { still: false })).toBeNull()
    expect(host.querySelector('canvas')).toBeNull()
  })

  it('frees its GPU objects, its context and its canvas when stopped', () => {
    const gl = withFakeWebgl()
    const host = document.createElement('div')
    const stop = startSwirl(host, { still: true })
    expect(host.querySelector('canvas')).not.toBeNull()
    stop?.()
    expect(gl.deleteBuffer).toHaveBeenCalledTimes(1)
    expect(gl.deleteProgram).toHaveBeenCalledTimes(1)
    expect(gl.deleteShader).toHaveBeenCalledTimes(2)
    expect(gl.loseContext).toHaveBeenCalledTimes(1)
    expect(host.querySelector('canvas')).toBeNull()
  })

  it('hands over to the fallback when the GPU drops the context (iOS)', () => {
    withFakeWebgl()
    const host = document.createElement('div')
    const onLost = vi.fn()
    startSwirl(host, { still: false, onLost })
    const lost = new Event('webglcontextlost', { cancelable: true })
    host.querySelector('canvas')!.dispatchEvent(lost)
    expect(lost.defaultPrevented).toBe(true)
    expect(onLost).toHaveBeenCalledTimes(1)
    expect(host.querySelector('canvas')).toBeNull()
  })

  it('renders a decorative, input-free background with a turning CSS fallback', () => {
    withoutWebgl()
    const { container } = render(<SwirlBackground still={false} />)
    const root = container.firstElementChild
    expect(root).toHaveAttribute('aria-hidden', 'true')
    expect(root?.className).toMatch(/pointer-events-none/)
    expect(container.querySelector('canvas')).toBeNull()
    expect(container.querySelector('.animate-swirl')).not.toBeNull()
  })

  it('keeps the CSS fallback still when frozen (account setting or prop)', () => {
    withoutWebgl()
    const { container } = render(<SwirlBackground still />)
    expect(container.querySelector('.animate-swirl')).toBeNull()
  })
})
