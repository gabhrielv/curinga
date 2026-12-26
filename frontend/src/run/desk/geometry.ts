/** Where everything lies on the desk, in px of its stage. Pure: the sizes are the approved mockup's,
 * drawn for a phone 390 px wide and scaled by the width (DESIGN.md §13). */

import type { RunDeal, RunStop, RunView } from '../../net/protocol'

export type Point = [x: number, y: number]
export interface Box { left: number; top: number; width: number; height: number }

/** The map's own paper: where the stops go. */
export interface MapPaper { width: number; height: number; row: number; top: number }

export interface Layout {
  /** The stage's scale: 1 on a phone 390 px wide. */
  k: number
  width: number
  height: number
  /** How tall the seals' band is, at the foot of the desk. */
  band: number
  book: Box
  /** The page's inside, in the book. */
  page: Box
  /** The closed ledger, on the desk. */
  cover: Box
  ribbon: number
  map: MapPaper
}

const PHONE = 390
const FLOORS = 8
const HEAD = 80 // the debt and the Fichas, over the map

export function layoutDesk(width: number, height: number, two: boolean): Layout {
  const k = width / PHONE
  const band = (two ? 110 : 86) * k
  const book = { left: -23 * k, top: 4 * k, width: 418 * k, height: height - band - 4 * k }
  const page = { left: 47 * k, top: 30 * k, width: 324 * k, height: book.height - 58 * k }
  const map = page.height - HEAD
  return {
    k, width, height, band, book, page,
    cover: { left: book.left + 22 * k, top: -6 * k, width: 392 * k, height: book.height + 16 * k },
    ribbon: book.left + 245 * k,
    // the boss takes the top; the first floor stands a little over the foot
    map: { width: page.width, height: map, top: HEAD, row: (map - 24 - 62) / (FLOORS - 0.65) },
  }
}

// ------------------------------------------------------------------ the map
/** A stop's own small shift, from -1 to 1, the same at every look: a map drawn by hand. */
const shift = (stop: RunStop, of: number) => ((stop.floor * 37 + stop.column * 61 + of) % 21) / 10 - 1

export function stopAt(map: MapPaper, stop: RunStop): Point {
  if (stop.kind === 'boss') return [map.width / 2, 30]
  return [
    map.width * (0.13 + 0.247 * stop.column) + shift(stop, 5) * 7,
    map.height - 24 - (stop.floor - 1) * map.row + shift(stop, 13) * Math.min(4, map.row * 0.06),
  ]
}

/** Where a way into the boss ends: under his name, on the side it comes from. */
export const gateFrom = (map: MapPaper, [x]: Point): Point => [map.width / 2 + (x - map.width / 2) * 0.22, 42]

/** A slightly bent line between two stops, `cut` px short of each. */
export function wayOf([x0, y0]: Point, [x1, y1]: Point, cut = 20, end = cut): string {
  const far = Math.hypot(x1 - x0, y1 - y0) || 1
  const ux = (x1 - x0) / far, uy = (y1 - y0) / far
  const from: Point = [x0 + ux * cut, y0 + uy * cut], to: Point = [x1 - ux * end, y1 - uy * end]
  const bend = (Math.abs(Math.round(x0 * 7 + y1 * 3)) % 9) - 4
  const middle: Point = [(from[0] + to[0]) / 2 - uy * bend, (from[1] + to[1]) / 2 + ux * bend]
  const at = ([x, y]: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`
  return `M${at(from)}Q${at(middle)} ${at(to)}`
}

/** How many steps a fight is worth. */
export const RULER = 10

export const stopOf = (view: RunView, id: string | undefined): RunStop | undefined => view.map.find((stop) => stop.id === id)

/** The stops one step ahead of me, whatever lies on the desk now. */
export function nextStops(view: RunView): Set<string> {
  if (view.open.length) return new Set(view.open)
  const here = stopOf(view, view.path.at(-1))
  return new Set(here ? here.to : view.map.filter((stop) => stop.floor === 1).map((stop) => stop.id))
}

/** Every stop I may still get to. */
export function reachable(view: RunView): Set<string> {
  const found = new Set<string>()
  const ahead = [...nextStops(view)]
  for (let id = ahead.pop(); id !== undefined; id = ahead.pop()) {
    if (found.has(id)) continue
    found.add(id)
    ahead.push(...(stopOf(view, id)?.to ?? []))
  }
  return found
}

/** A point of the map, on the stage: where the pen's nib goes. */
export const onStage = (at: Layout, [x, y]: Point): Point =>
  [at.book.left + at.page.left + x, at.book.top + at.page.top + at.map.top + y]

// ------------------------------------------------------------------ the seals
export interface SealPlace { left: number; top: number; size: number; turn: number }

const isLoose = (deal: RunDeal) => deal.style === 'aside'
/** How much wider a seal's picture is than the wax in it. */
const MARGIN = 1.26

/** How many places the row has, and whether it takes two rows. */
export function sealRows(view: RunView): { shown: number; two: boolean } {
  const loose = view.deals.filter(isLoose).length
  const shown = Math.max(view.deals.length - loose, view.slots ?? 6)
  return { shown, two: shown + (loose ? 1 : 0) > 7 }
}

export function placeSeals(view: RunView, { width, band, k }: Layout): { seals: SealPlace[]; slots: SealPlace[] } {
  const { shown, two } = sealRows(view)
  const loose = view.deals.filter(isLoose).length
  const per = two ? Math.ceil(shown / 2) : shown
  const free = width - 20 * k - (loose ? (two ? 56 : 62) * k : 0)
  const size = Math.min((two ? 46 : 60) * k, free / per - 4 * k)
  const gap = Math.min(13 * k, (free - size * per) / Math.max(1, per - 1))
  const left = 10 * k + (free - size * per - gap * (per - 1)) / 2
  const at = (i: number): Point =>
    [left + (i % per) * (size + gap), two ? 5 * k + Math.floor(i / per) * (size + 3 * k) : 14 * k]
  const picture = size * MARGIN
  const around = ([x, y]: Point, turn: number): SealPlace =>
    ({ left: Math.max(0, x - (picture - size) / 2), top: Math.max(0, y - (picture - size) / 2), size: picture, turn })
  let rowed = 0, aside = 0
  const seals = view.deals.map((deal) => {
    if (!isLoose(deal)) { const i = rowed++; return around(at(i), ((i * 47) % 17) - 8) }
    const i = aside++
    const step = Math.min(size * 0.66, (band - size - 12 * k) / Math.max(1, loose - 1))
    return around([width - size - 9 * k - (i % 2) * 7 * k, (two ? 8 : 4) * k + i * step], 21 - (i % 2) * 42)
  })
  const hollow = size * 0.8
  const slots = view.slots === null ? [] : Array.from({ length: shown }, (_, i) => {
    const [x, y] = at(i)
    return { left: x + (size - hollow) / 2, top: y + (size - hollow) / 2, size: hollow, turn: 0 }
  })
  return { seals, slots }
}

// ------------------------------------------------------------------ the pen
/** Where the pen's nib is, on the stage, and which way it leans. */
export interface Rest { x: number; y: number; rotation: number }

/** Where the nib lies on a stop: at its foot, the pen over the floors already crossed. */
export function restOn(layout: Layout, view: RunView, id: string | undefined): Rest {
  const stop = stopOf(view, id)
  if (!stop) return { x: layout.width * 0.35, y: layout.height - layout.band - 14 * layout.k, rotation: -68 }
  const [x, y] = onStage(layout, stopAt(layout.map, stop))
  const right = x > layout.width * 0.56
  return { x: x + (right ? -3 : 3), y: y + 5, rotation: right ? 24 : -24 }
}
