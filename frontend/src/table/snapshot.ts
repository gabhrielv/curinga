import type { Rect } from './fx'

/*
 * What the poker table shows, read from its data hooks after each render, and what changed since
 * the last read. The motion layer animates the difference (spec §8): React always draws the final
 * state, and the planner decides how each change gets there. Positions are kept relative to the
 * table's root, so scrolling the page between two reads is not a change.
 */

export interface CardSnap { face: string; place: string; node: Element; rect: Rect }
export interface BetSnap { amount: number; chips: number; node: Element; rect: Rect }

export interface Snap {
  /** The hand the table draws (data-hand), staged or live. */
  hand: string | null
  cards: Map<string, CardSnap>
  bets: Map<string, BetSnap>
  /** Chips in the pot's pile (the desktop table); 0 without a pile. */
  pile: number
  dealer: Rect | null
}

/** Where an element is, relative to the table's root: its center, and its size before any transform. */
export function relRect(el: Element, origin: { left: number; top: number }): Rect {
  const r = el.getBoundingClientRect()
  const box = el as HTMLElement
  return { x: r.left - origin.left + r.width / 2, y: r.top - origin.top + r.height / 2, w: box.offsetWidth || r.width, h: box.offsetHeight || r.height }
}

export function snapshot(root: Element): Snap {
  const origin = root.getBoundingClientRect()
  const cards = new Map<string, CardSnap>()
  for (const el of root.querySelectorAll('[data-card-key]')) {
    cards.set(el.getAttribute('data-card-key')!, {
      face: el.getAttribute('data-face') ?? 'back',
      place: el.closest('[data-place]')?.getAttribute('data-place') ?? '',
      node: el,
      rect: relRect(el, origin),
    })
  }
  const bets = new Map<string, BetSnap>()
  for (const el of root.querySelectorAll('[data-bet-key]')) {
    bets.set(el.getAttribute('data-bet-key')!, {
      amount: Number(el.getAttribute('data-amount') ?? 0),
      chips: el.querySelectorAll('[data-chip]').length,
      node: el,
      rect: relRect(el, origin),
    })
  }
  const dealer = root.querySelector('[data-reward="dealer"]')
  return {
    hand: root.getAttribute('data-hand'),
    cards,
    bets,
    pile: root.querySelectorAll('[data-reward="pile"] [data-chip]').length,
    dealer: dealer ? relRect(dealer, origin) : null,
  }
}

export type Change =
  /** The table moved on to another hand: every card of the old one is gone, every new one dealt. */
  | { kind: 'hand' }
  | { kind: 'dealt'; key: string }
  | { kind: 'gone'; key: string; card: CardSnap }
  /** The same card turned over (a showdown, a run-out). */
  | { kind: 'turned'; key: string; up: boolean }
  /** The same card moved to another place (my live hand, from the bar to the felt). */
  | { kind: 'moved'; key: string; from: Rect }
  /** A bet grew: chips `from`..`to` of its stack are new (both 0 for a pill). */
  | { kind: 'chips'; key: string; from: number; to: number; amount: number; added: number }
  /** A bet left the felt (the street ended). */
  | { kind: 'gathered'; key: string; bet: BetSnap }
  /** The pot's pile grew (or emptied). */
  | { kind: 'pile'; from: number; to: number }
  | { kind: 'dealer'; from: Rect }

export function diffSnaps(prev: Snap, next: Snap): Change[] {
  const out: Change[] = []
  if (prev.hand !== null && next.hand !== null && prev.hand !== next.hand) out.push({ kind: 'hand' })
  for (const [key, card] of next.cards) {
    const was = prev.cards.get(key)
    if (!was) out.push({ kind: 'dealt', key })
    else if (was.face !== card.face && (was.face === 'back') !== (card.face === 'back')) out.push({ kind: 'turned', key, up: card.face !== 'back' })
    else if (was.place !== card.place) out.push({ kind: 'moved', key, from: was.rect })
  }
  for (const [key, card] of prev.cards) if (!next.cards.has(key)) out.push({ kind: 'gone', key, card })
  for (const [key, bet] of next.bets) {
    const was = prev.bets.get(key)
    if (!was) out.push({ kind: 'chips', key, from: 0, to: bet.chips, amount: bet.amount, added: bet.amount })
    else if (bet.amount > was.amount) out.push({ kind: 'chips', key, from: Math.min(was.chips, bet.chips), to: bet.chips, amount: bet.amount, added: bet.amount - was.amount })
  }
  for (const [key, bet] of prev.bets) if (!next.bets.has(key)) out.push({ kind: 'gathered', key, bet })
  if (next.pile !== prev.pile) out.push({ kind: 'pile', from: prev.pile, to: next.pile })
  if (prev.dealer && next.dealer && Math.hypot(prev.dealer.x - next.dealer.x, prev.dealer.y - next.dealer.y) > 4) out.push({ kind: 'dealer', from: prev.dealer })
  return out
}
