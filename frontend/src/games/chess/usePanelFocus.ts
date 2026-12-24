import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react'

/** The focus of a panel over the table (a sheet, a card's rule): on `first` when it opens; Escape closes
 * it, and the control that opened it gets the focus back. */
export function usePanelFocus(first: RefObject<HTMLElement | null>, onClose: () => void): void {
  const closeRef = useRef(onClose)
  useLayoutEffect(() => { closeRef.current = onClose })
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    first.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); closeRef.current() } }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); if (opener?.isConnected) opener.focus() }
  }, [first])
}
