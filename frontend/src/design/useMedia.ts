import { useCallback, useSyncExternalStore } from 'react'

/** Tailwind's `lg`: the desktop poker table (layout A) from here up. */
export const DESKTOP = '(min-width: 64rem)'

const listQuery = (query: string) => (typeof window === 'undefined' ? undefined : window.matchMedia?.(query))

/** Whether a media query matches now; false where matchMedia does not exist (jsdom). */
export function useMedia(query: string): boolean {
  // One subscription per query: a new function each render would make React subscribe again every time.
  const subscribe = useCallback((notify: () => void) => {
    const list = listQuery(query)
    list?.addEventListener('change', notify)
    return () => list?.removeEventListener('change', notify)
  }, [query])
  return useSyncExternalStore(subscribe, () => listQuery(query)?.matches === true, () => false)
}
