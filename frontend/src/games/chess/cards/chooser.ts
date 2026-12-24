/** Choosing the squares a card is played on, from what the server says it asks for (`ChessNeed`) and
 * nothing else: no card is named here, so a new one that asks for squares needs no change. */

import type { ChessNeed, ChessOffer, Square } from '../../../net/protocol'
import type { Staging } from './common'

export interface Pick {
  /** How many squares the card asks for. */
  count: number
  /** The squares that may be chosen. */
  options: readonly Square[]
  /** The only valid choices, when not every choice among the options is one. */
  sets: readonly (readonly Square[])[] | null
  /** In the order they were marked. */
  chosen: readonly Square[]
  /** Those that came with the suggestion: they give way to the player's own. */
  given: readonly Square[]
}

/** The choice opens with the server's suggestion marked. */
export function openPick(need: ChessNeed): Pick {
  return { count: need.count, options: need.options, sets: need.sets, chosen: need.suggest, given: need.suggest }
}

/** Some valid choice has all of these squares. */
const together = (pick: Pick, squares: readonly Square[]): boolean =>
  pick.sets === null || pick.sets.some((set) => squares.every((sq) => set.includes(sq)))

/** A tap on a square takes it out or puts it in. What cannot go with a new one leaves, and so does a
 * square of the suggestion when the choice is full; one the player put there never leaves by itself.
 * The same object comes back when the tap changes nothing. */
export function toggle(pick: Pick, square: Square): Pick {
  if (!pick.options.includes(square)) return pick
  if (pick.chosen.includes(square)) return { ...pick, chosen: pick.chosen.filter((sq) => sq !== square) }
  let kept: Square[] = []
  for (const sq of [...pick.chosen].reverse()) if (together(pick, [square, sq, ...kept])) kept = [sq, ...kept]
  if (kept.length >= pick.count) {
    const out = kept.find((sq) => pick.given.includes(sq))
    if (out === undefined) return pick
    kept = kept.filter((sq) => sq !== out)
  }
  return { ...pick, chosen: [...kept, square], given: pick.given.filter((sq) => sq !== square) }
}

/** The card can be played on what is marked. */
export function ready(pick: Pick): boolean {
  return pick.chosen.length === pick.count && together(pick, pick.chosen)
}

/** What is being chosen, as the boards show it: they light the squares that answer a tap and mark the
 * chosen ones. While there is one, a tap chooses and no piece moves. */
export interface Choice {
  lit: ReadonlySet<Square>
  chosen: ReadonlySet<Square>
  /** How the chosen squares are drawn. */
  ground: Staging['ground']
  /** A piece shown as what it would become. */
  look: { square: Square; kind: string } | null
}

export function choiceOf(pick: Pick, ground: Staging['ground']): Choice {
  return { lit: new Set(pick.options), chosen: new Set(pick.chosen), ground, look: null }
}

export function choiceOfOffers(offers: readonly ChessOffer[], looking: number | null): Choice {
  const offer = looking === null ? undefined : offers[looking]
  return {
    lit: new Set(offers.map((o) => o.square)), chosen: new Set(offer ? [offer.square] : []), ground: 'light',
    look: offer ? { square: offer.square, kind: offer.to } : null,
  }
}
