import type { RefObject } from 'react'

/** Me, on the desk: the nib is at the element's own point, so placing it is placing the nib. */
export function Pen({ src, at }: { src: string; at: RefObject<HTMLDivElement | null> }) {
  return <div className="desk-pen" ref={at} aria-hidden="true"><img src={src} alt="" /></div>
}
