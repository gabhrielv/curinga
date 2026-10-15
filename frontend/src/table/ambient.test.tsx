import { render } from '@testing-library/react'
import { gsap } from 'gsap'
import { MotionConfig } from 'motion/react'
import { act, useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../design/motion'
import { useTableAmbient } from './ambient'
import { FeltAmbient } from './FeltAmbient'
import css from '../index.css?raw'

function Table({ desk }: { desk: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  useTableAmbient(root, { desk, enabled: true })
  return (
    <div ref={root}>
      <FeltAmbient desk={desk} className="absolute inset-0" />
      <div data-reward="oval" />
      <span data-reward="dealer" />
      <div data-place="felt"><span data-card-key="1:me-0" className="tc"><span className="tc-in" /></span></div>
    </div>
  )
}

// Like PokerTable: crossing the desktop breakpoint draws another table, with another root.
function Swapping({ desk }: { desk: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  useTableAmbient(root, { desk, enabled: true })
  return <div ref={root} key={desk ? 'desk' : 'phone'}><span data-reward="dealer" /></div>
}

/**
 * The browser's frames, by hand: each one runs every callback asked for before it, as a real
 * frame does (the dust and the frame watch each keep a loop).
 */
function stubFrames(): (t: number) => void {
  const asked = new Map<number, FrameRequestCallback>()
  let id = 0
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { asked.set(++id, cb); return id })
  vi.stubGlobal('cancelAnimationFrame', (n: number) => asked.delete(n))
  return (t) => {
    const now = [...asked.values()]
    asked.clear()
    act(() => now.forEach((cb) => cb(t)))
  }
}

/** Frames every `ms` from `from` up to `to` (both in ms); returns where it stopped. */
function play(frame: (t: number) => void, from: number, to: number, ms: number): number {
  let t = from
  for (; t <= to; t += ms) frame(t)
  return t
}

describe('the table at rest (spec §5)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    setUserReducedMotion(null)
    sessionStorage.clear()
    document.querySelector('.reward-fx-layer')?.remove()
  })

  it('lights the felt with a lamp and a running rim, and the dust only on the desktop', () => {
    const { container, rerender } = render(<Table desk={false} />)
    expect(container.querySelector('.felt-lamp')).not.toBeNull()
    expect(container.querySelector('.felt-rimlight')).not.toBeNull()
    expect(container.querySelector('canvas')).toBeNull()
    rerender(<Table desk />)
    expect(container.querySelector('canvas')).not.toBeNull()
  })

  it('draws the dust every frame without measuring its canvas every frame', () => {
    const frame = stubFrames()
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    const pen = { clearRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), fillStyle: '' }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as unknown as CanvasRenderingContext2D)
    const measured = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    render(<Table desk />)
    for (let i = 0; i < 30; i++) frame(i * 16)
    expect(pen.clearRect).toHaveBeenCalledTimes(30)
    expect(measured.mock.calls.length).toBeLessThanOrEqual(1) // a layout read per frame would cost a forced layout each time
  })

  it('floats the dust at the same speed on a 60 Hz screen and a 120 Hz one', () => {
    const after = (hz: number) => {
      const frame = stubFrames()
      vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
      vi.spyOn(Math, 'random').mockReturnValue(0.5)
      const ys: number[] = []
      const pen = { clearRect: vi.fn(), beginPath: () => ys.splice(0), arc: (_x: number, y: number) => ys.push(y), fill: vi.fn(), fillStyle: '' }
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as unknown as CanvasRenderingContext2D)
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
      const { unmount } = render(<Table desk />)
      for (let i = 0; i <= hz; i++) frame((i * 1000) / hz) // one second
      unmount()
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
      return ys[0] ?? Number.NaN
    }
    expect(after(120)).toBeCloseTo(after(60), 0)
  })

  describe('on a browser that cannot keep up (no GPU, a blocked driver)', () => {
    const lit = (c: HTMLElement) => ({
      lamp: c.querySelector('.felt-lamp') !== null, rim: c.querySelector('.felt-rimlight') !== null, dust: c.querySelector('canvas') !== null,
    })
    beforeEach(() => vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }))

    it('puts out the lamp, the rim light and the dust when the felt draws under 25 frames a second', () => {
      const frame = stubFrames()
      const { container } = render(<Table desk />)
      play(frame, 0, 2900, 50) // 20 fps, not yet a whole measure
      expect(lit(container)).toEqual({ lamp: true, rim: true, dust: true })
      play(frame, 2950, 3500, 50)
      expect(lit(container)).toEqual({ lamp: false, rim: false, dust: false })
    })

    it('keeps them at 30 frames a second, where battery savers cap the browser', () => {
      const frame = stubFrames()
      const { container } = render(<Table desk />)
      play(frame, 0, 10_000, 1000 / 30)
      expect(lit(container)).toEqual({ lamp: true, rim: true, dust: true })
    })

    it('shrugs off a few long stalls, like a page opening with its shaders still to compile', () => {
      const frame = stubFrames()
      const { container } = render(<Table desk />)
      let t = 0
      for (const stall of [500, 533, 683, 733]) t = play(frame, t + stall, t + stall + 140, 16) // 2.4 s of 3 frozen
      play(frame, t, t + 4000, 16)
      expect(lit(container)).toEqual({ lamp: true, rim: true, dust: true })
    })

    it('does not count the time a hidden tab draws nothing', () => {
      const frame = stubFrames()
      const { container } = render(<Table desk />)
      const t = play(frame, 0, 3020, 16) // a measure ends at 3008 and the next one has drawn a frame
      play(frame, t + 8000, t + 12_000, 16) // back from another tab
      expect(lit(container)).toEqual({ lamp: true, rim: true, dust: true })
    })

    it('keeps the felt light for the rest of the session, on any table it draws next', () => {
      const frame = stubFrames()
      const first = render(<Table desk />)
      play(frame, 0, 3500, 50)
      first.unmount()
      const { container } = render(<Table desk={false} />)
      expect(lit(container)).toEqual({ lamp: false, rim: false, dust: false })
    })

    it('goes light just the same where the browser blocks sessionStorage', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError') })
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError') })
      const frame = stubFrames()
      const { container } = render(<Table desk />)
      play(frame, 0, 3500, 50)
      expect(lit(container)).toEqual({ lamp: false, rim: false, dust: false })
    })

    it('leaves the stars and the tilt, which cost next to nothing', () => {
      vi.spyOn(Math, 'random').mockReturnValue(0) // the first star after 1.1 s, on the disc
      const frame = stubFrames()
      const { container } = render(<Table desk />)
      play(frame, 0, 3500, 50)
      act(() => vi.advanceTimersByTime(1150))
      expect(document.querySelectorAll('.reward-fx-layer .tm-twinkle')).toHaveLength(1)
      container.firstElementChild!.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 10, bubbles: true }))
      expect(container.querySelector<HTMLElement>('[data-card-key="1:me-0"]')!.style.getPropertyValue('--go')).toBe('1')
      vi.restoreAllMocks()
    })

    it('stops watching the frames once the felt is light, on this table and the next', () => {
      const asked = vi.fn()
      const frame = stubFrames()
      const first = render(<Table desk />)
      play(frame, 0, 3500, 50)
      vi.stubGlobal('requestAnimationFrame', asked)
      frame(3600)
      first.unmount()
      render(<Table desk />)
      expect(asked).not.toHaveBeenCalled()
    })
  })

  it('twinkles now and then on the chips, the disc or the rim', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0) // the first star after 1.1 s, on the disc (there are no chips)
    render(<Table desk />)
    act(() => vi.advanceTimersByTime(1150))
    expect(document.querySelectorAll('.reward-fx-layer .tm-twinkle')).toHaveLength(1)
    act(() => vi.advanceTimersByTime(700))
    expect(document.querySelectorAll('.reward-fx-layer .tm-twinkle')).toHaveLength(0)
    vi.restoreAllMocks()
  })

  it('lets no star twinkle in a hidden tab', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    render(<Table desk />)
    act(() => vi.advanceTimersByTime(6000))
    expect(document.querySelectorAll('.reward-fx-layer .tm-twinkle')).toHaveLength(0)
    vi.restoreAllMocks()
  })

  it('stops the dust and the stars when reduced motion is turned on mid-game', () => {
    const { container, rerender } = render(<MotionConfig reducedMotion="never"><Table desk /></MotionConfig>)
    expect(container.querySelector('canvas')).not.toBeNull()
    rerender(<MotionConfig reducedMotion="always"><Table desk /></MotionConfig>) // the profile's setting, as the app shell applies it
    expect(container.querySelector('canvas')).toBeNull()
    act(() => vi.advanceTimersByTime(6000))
    expect(document.querySelectorAll('.reward-fx-layer .tm-twinkle')).toHaveLength(0)
  })

  it('stops the dust when the system asks for reduced motion mid-game', () => {
    let reduce = false
    const listeners = new Set<() => void>()
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      get matches() { return reduce && query.includes('reduce') },
      addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f),
      addListener: (f: () => void) => listeners.add(f), removeListener: (f: () => void) => listeners.delete(f),
    })))
    const { container } = render(<Table desk />)
    expect(container.querySelector('canvas')).not.toBeNull()
    reduce = true
    act(() => listeners.forEach((f) => f()))
    expect(container.querySelector('canvas')).toBeNull()
  })

  it('lays my cards flat again when reduced motion is turned on while they tilt', () => {
    const { container, rerender } = render(<MotionConfig reducedMotion="never"><Table desk /></MotionConfig>)
    container.firstElementChild!.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 10, bubbles: true }))
    const card = container.querySelector<HTMLElement>('[data-card-key="1:me-0"]')!
    expect(card.style.getPropertyValue('--go')).toBe('1')
    rerender(<MotionConfig reducedMotion="always"><Table desk /></MotionConfig>)
    expect(card.style.getPropertyValue('--go')).toBe('')
    expect(gsap.getProperty(card, 'rotationY')).toBe(0)
  })

  it('tilts my cards toward the mouse on the desktop', () => {
    const { container } = render(<Table desk />)
    container.firstElementChild!.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 10, bubbles: true }))
    const card = container.querySelector<HTMLElement>('[data-card-key="1:me-0"]')!
    expect(card.style.getPropertyValue('--go')).toBe('1')
  })

  it('drifts the lamp on three sines: across in 9 s, up and down in 6.5 s, its glow in 4.2 s', () => {
    const rule = (selector: string) => {
      const at = css.indexOf(`${selector} {`)
      return at < 0 ? '' : css.slice(at, css.indexOf('}', at))
    }
    // Each one alternates, so a full sine lasts twice its duration.
    expect(rule('.felt-lamp')).toMatch(/animation: felt-lamp-x 4\.5s ease-in-out infinite alternate/)
    expect(rule('.felt-lamp::before')).toMatch(/felt-lamp-y 3\.25s ease-in-out infinite alternate/)
    expect(rule('.felt-lamp::before')).toMatch(/felt-lamp-glow 2\.1s ease-in-out infinite alternate/)
  })

  it('draws no lamp and no rim light under reduced motion, still or not', () => {
    setUserReducedMotion(true)
    const { container } = render(<Table desk />)
    expect(container.querySelector('.felt-lamp')).toBeNull()
    expect(container.querySelector('.felt-rimlight')).toBeNull()
  })

  it('keeps still under reduced motion', () => {
    setUserReducedMotion(true)
    const { container } = render(<Table desk />)
    act(() => vi.advanceTimersByTime(6000))
    expect(document.querySelectorAll('.reward-fx-layer .tm-twinkle')).toHaveLength(0)
    container.firstElementChild!.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 10, bubbles: true }))
    expect(container.querySelector<HTMLElement>('[data-card-key="1:me-0"]')!.style.getPropertyValue('--go')).toBe('')
  })

  it('follows the table to its new root when the window crosses the desktop breakpoint', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0) // the first star after 1.1 s, on the disc, 4 px up and left
    const { container, rerender } = render(<Swapping desk={false} />)
    rerender(<Swapping desk />)
    const disc = container.querySelector('[data-reward="dealer"]')!
    disc.getBoundingClientRect = () => ({ left: 500, top: 300, width: 20, height: 20 }) as DOMRect
    act(() => vi.advanceTimersByTime(1150))
    const stars = document.querySelectorAll('.reward-fx-layer .tm-twinkle')
    expect(stars).toHaveLength(1)
    expect(gsap.getProperty(stars[0]!, 'x')).toBe(506)
    vi.restoreAllMocks()
  })
})
