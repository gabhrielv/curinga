/** The desk itself, under its lamp: whose it is, what lies on it, and the papers over it all. */

import { type ReactNode, useLayoutEffect, useRef } from 'react'
import type { Art } from '../art'
import { type Light, moveLamp } from './motion'
import './desk.css'

interface Props {
  creditor: string
  art: Art
  stage: (node: HTMLDivElement | null) => void
  light: Light
  papers: ReactNode
  /** Something is being told: nothing on the desk to touch. */
  still?: boolean
  children: ReactNode
}

export function Surface({ creditor, art, stage, light, papers, still = false, children }: Props) {
  const lamp = useRef<HTMLDivElement>(null)
  const lit = useRef(false)
  const { x, y, scale } = light
  useLayoutEffect(() => {
    moveLamp(lamp.current!, { x, y, scale }, lit.current)
    lit.current = true
  }, [x, y, scale])
  const pictures = Object.fromEntries(
    Object.entries({ page: art.page, cover: art.cover, emblem: art.emblem }).map(([name, src]) => [`--${name}`, `url(${src})`]))
  return (
    <div className="desk" data-creditor={creditor} style={pictures}>
      <div className="desk-top" key={art.desk} style={{ backgroundImage: `url(${art.desk})` }} />
      <div className="desk-stage" ref={stage}>
        <div className="desk-things" inert={Boolean(papers) || still}>{children}</div>
        <div className="desk-lamp" ref={lamp} aria-hidden="true" />
        <div className="desk-dusk" aria-hidden="true" />
        <div className="desk-papers">{papers}</div>
      </div>
    </div>
  )
}
