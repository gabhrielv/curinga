import { useEffect, useSyncExternalStore } from 'react'

// A browser drawing without the GPU (Firefox's software WebRender, a blocked driver, a virtual
// machine) paints the lamp, the rim light and the dust on the processor: 12 frames a second on a
// laptop that holds 60 with them off. The felt watches its own frames and, past this, goes light.

/** One measure of the frames. */
const WINDOW_MS = 3000
/** A median frame this long is under 25 frames a second; a 30 fps cap (battery savers) stays below it. */
const SLOW_FRAME_MS = 40
/** Longer than this is a hidden tab coming back, not a frame: the measure starts over. */
const GAP_MS = 1000
/** Lasts the tab's session, so reloading the page does not measure it again. */
const KEY = 'curinga:felt-light'

let light = false // where sessionStorage is blocked
const listeners = new Set<() => void>()

function isLight(): boolean {
  try {
    return sessionStorage.getItem(KEY) === '1'
  } catch {
    return light
  }
}

function goLight(): void {
  try {
    sessionStorage.setItem(KEY, '1')
  } catch {
    light = true
  }
  for (const notify of listeners) notify()
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify)
  return () => listeners.delete(notify)
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0

/** Whether the felt dropped its lamp, rim light and dust in this tab, the frames being too slow. */
export function useSlowFrames(): boolean {
  return useSyncExternalStore(subscribe, isLight, () => false)
}

/** While on, measures the frames every 3 s and puts the felt's loops out for good when they are too slow. */
export function useWatchFrames(on: boolean): void {
  useEffect(() => {
    if (!on) return
    let frame = 0
    let last: number | null = null
    let since = 0
    const gaps: number[] = []
    const tick = (t: number) => {
      // A few long stalls (shaders compiling) barely move the median; they count like any frame.
      if (last === null || t - last > GAP_MS) {
        gaps.length = 0
        since = t
      } else gaps.push(t - last)
      last = t
      if (t - since >= WINDOW_MS) {
        if (median(gaps) > SLOW_FRAME_MS) return goLight()
        gaps.length = 0
        since = t
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [on])
}
