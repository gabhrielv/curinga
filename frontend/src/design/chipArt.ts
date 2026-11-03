/** The chips' values, biggest first (DESIGN.md "Chips"). */
export const DENOMINATIONS = [500, 100, 25, 5, 1] as const
export type Denomination = (typeof DENOMINATIONS)[number]

/*
 * The "Valor" chip (DESIGN.md "Chips"): flat, seen from above, six inserts on the edge and the value
 * engraved in Limelight under its suit. The color says the value and stands out on the green felt.
 * Each value is drawn once in the page's sprite (ChipSprite); every chip on the page points to it.
 */

export interface ChipArt { body: string; edge: string; insert: string; inlay: string; ink: string; suit: string }

export const CHIP_ART: Record<Denomination, ChipArt> = {
  1: { body: '#a7b0ad', edge: '#6f7875', insert: '#f3ebd9', inlay: '#f6efdc', ink: '#3d4442', suit: '♣' },
  5: { body: '#efe6cf', edge: '#cdbf9c', insert: '#7a1424', inlay: '#fbf7ec', ink: '#7a1424', suit: '♣' },
  25: { body: '#8c1527', edge: '#5a0c18', insert: '#f3ebd9', inlay: '#f6efdc', ink: '#8c1527', suit: '♥' },
  100: { body: '#1b1b21', edge: '#08080b', insert: '#f3ebd9', inlay: '#f6efdc', ink: '#1b1b21', suit: '♠' },
  500: { body: '#d4af37', edge: '#8d6f17', insert: '#1b1b21', inlay: '#f3dd92', ink: '#5a4510', suit: '♦' },
}

/** A value's drawing in the sprite; the lite one, for chips under 24 px, drops the engraving. */
export const chipSymbol = (value: Denomination, lite = false) => `chip-${value}${lite ? '-lite' : ''}`
export const LITE_BELOW = 24
/** Chips in flight with no value of their own (a win's fountain, a coin rain): a mix, mostly small. */
export const CHIP_MIX: Denomination[] = [25, 5, 100, 25, 5, 500]

const point = (r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180
  return [r * Math.cos(a), r * Math.sin(a)] as const
}

/** `n` inserts on the edge: annular sectors between radii r0 and r1, `span` degrees wide. */
export function inserts(n: number, r0: number, r1: number, span: number): string {
  let d = ''
  for (let i = 0; i < n; i++) {
    const at = (i * 360) / n
    const [a1x, a1y] = point(r1, at - span / 2), [a2x, a2y] = point(r1, at + span / 2)
    const [b2x, b2y] = point(r0, at + span / 2), [b1x, b1y] = point(r0, at - span / 2)
    d += `M${a1x.toFixed(2)} ${a1y.toFixed(2)}A${r1} ${r1} 0 0 1 ${a2x.toFixed(2)} ${a2y.toFixed(2)}`
      + `L${b2x.toFixed(2)} ${b2y.toFixed(2)}A${r0} ${r0} 0 0 0 ${b1x.toFixed(2)} ${b1y.toFixed(2)}Z`
  }
  return d
}

const SVG = 'http://www.w3.org/2000/svg'

/**
 * A chip as a DOM node, for the effects outside React (chips in flight): the flat shadow and the rim
 * stay put, so the light always comes from above, and only the face turns.
 */
export function chipNode(value: Denomination, size: number, rotation = 0): SVGSVGElement {
  const art = CHIP_ART[value]
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '-50 -50 100 100')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('overflow', 'visible')
  const shadow = document.createElementNS(SVG, 'circle')
  shadow.setAttribute('cy', '6'); shadow.setAttribute('r', '48'); shadow.setAttribute('fill', 'rgb(0 0 0 / 0.42)')
  const rim = document.createElementNS(SVG, 'circle')
  rim.setAttribute('cy', '3.5'); rim.setAttribute('r', '48'); rim.setAttribute('fill', art.edge)
  const g = document.createElementNS(SVG, 'g')
  g.setAttribute('transform', `rotate(${rotation})`)
  const use = document.createElementNS(SVG, 'use')
  use.setAttribute('href', `#${chipSymbol(value, size < LITE_BELOW)}`)
  for (const [k, v] of [['x', '-50'], ['y', '-50'], ['width', '100'], ['height', '100']]) use.setAttribute(k!, v!)
  g.appendChild(use)
  svg.append(shadow, rim, g)
  return svg
}
