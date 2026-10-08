import { useSyncExternalStore } from 'react'

/** Tailwind's `lg`: the desktop poker table (layout A) from here up. */
export const DESKTOP = '(min-width: 64rem)'

const listQuery = (query: string) => (typeof window === 'undefined' ? undefined : window.matchMedia?.(query))

/** Whether a media query matches now; false where matchMedia does not exist (jsdom). */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = listQuery(query)
      list?.addEventListener('change', notify)
      return () => list?.removeEventListener('change', notify)
    },
    () => listQuery(query)?.matches === true,
    () => false,
  )
}
