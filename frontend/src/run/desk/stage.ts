import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type Art, artNow, loadArt } from '../art'

/** A creditor's pictures; the ones before stay until the new ones are here. */
export function useArt(creditor: string): { creditor: string; art: Art } | null {
  const [ready, setReady] = useState<{ creditor: string; art: Art } | null>(() => {
    const art = artNow(creditor)
    return art && { creditor, art }
  })
  useEffect(() => {
    let here = true
    void loadArt(creditor).then((art) => { if (here) setReady({ creditor, art }) })
    return () => { here = false }
  }, [creditor])
  return ready
}

const measure = (node: HTMLElement | null) => ({ width: node?.clientWidth || 390, height: node?.clientHeight || 633 })

/** The stage the desk's things are placed on, and its size in px. */
export function useStage(): { stage: RefObject<HTMLDivElement | null>; measured: (node: HTMLDivElement | null) => void; size: { width: number; height: number } } {
  const stage = useRef<HTMLDivElement | null>(null)
  const [node, setNode] = useState<HTMLDivElement | null>(null)
  const [size, setSize] = useState(() => measure(null))
  useLayoutEffect(() => {
    if (!node) return
    const look = () => setSize((was) => { const now = measure(node); return was.width === now.width && was.height === now.height ? was : now })
    look()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(look)
    watch.observe(node)
    return () => watch.disconnect()
  }, [node])
  return { stage, measured: (found) => { stage.current = found; setNode(found) }, size }
}
