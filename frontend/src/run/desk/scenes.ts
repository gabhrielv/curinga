/** What is told on the desk between two of the server's views, before the page turns to the new one.
 * Pure: the desk plays these in order (Desk.tsx). */

import type { RunDeal, RunView, Settled } from '../../net/protocol'

/** What chance decided in an event: how many Fichas the dice paid (0: they took mine), or the deal lost. */
export interface Told { event: string; won: number; took: string | null }

export type Scene =
  /** The pen walks to the stop I chose. */
  | { kind: 'walk'; to: string }
  /** My name on the contract, and the seal of the deal it became. */
  | { kind: 'signed'; deal: RunDeal }
  | { kind: 'told'; told: Told }
  /** A fight's account. */
  | { kind: 'account' }
  /** QUITADO, and the debt is nothing. */
  | { kind: 'paid' }
  /** The bill torn in two. */
  | { kind: 'freed' }
  /** COBRADO. */
  | { kind: 'collected' }
  /** The ledger falls shut on the run. */
  | { kind: 'shut' }

/** `fought`: the page is the view from before a fight that just ended, told even if the account is
 * the same as the last one (two draws with a boss). */
export function scenesOf(page: RunView, view: RunView, fought = false): Scene[] {
  const over = view.phase === 'over'
  // a defeat that may be played again settles nothing yet: what is written there is an older fight
  if (view.phase === 'lost_fight') return []
  if (fought || ((page.phase === 'fight' || page.phase === 'lost_fight') && JSON.stringify(page.settled) !== JSON.stringify(view.settled))) {
    const told = fightOf(view)
    if (told) return told
  }
  if (over) return page.phase === 'over' ? [] : [{ kind: 'collected' }, { kind: 'shut' }]
  if (page.phase === 'deal') {
    const deal = view.deals.find(({ uid }) => !page.deals.some((mine) => mine.uid === uid))
    if (deal && deal.benefit === page.paper.benefit) return [{ kind: 'signed', deal }]
  }
  if (page.phase === 'event' && view.phase !== 'event') {
    const told = chanceOf(page, view)
    if (told) return [{ kind: 'told', told }]
  }
  const to = view.path.at(-1)
  return view.act === page.act && view.path.length > page.path.length && to !== undefined ? [{ kind: 'walk', to }] : []
}

function fightOf(view: RunView): Scene[] | null {
  if (!('stop' in view.settled)) return null
  const { stop, result } = view.settled as Settled
  const over = view.phase === 'over'
  if (stop === 'boss' && result === 'win') return over ? [{ kind: 'paid' }, { kind: 'freed' }, { kind: 'shut' }] : [{ kind: 'paid' }]
  if (stop === 'boss' && over) return [{ kind: 'collected' }, { kind: 'shut' }]
  return over ? [{ kind: 'account' }, { kind: 'collected' }, { kind: 'shut' }] : [{ kind: 'account' }]
}

function chanceOf(page: RunView & { phase: 'event' }, view: RunView): Told | null {
  const { event, choices } = page.paper
  if (event === 'dice') {
    const change = view.fichas - page.fichas
    const stake = Math.abs(choices.find(({ id }) => id === 'bet')?.fichas ?? 0)
    return change === 0 ? null : { event, won: change > 0 ? stake * 2 : 0, took: null }
  }
  if (event === 'inspector') {
    const took = page.deals.find(({ uid }) => !view.deals.some((kept) => kept.uid === uid))
    return took ? { event, won: 0, took: took.benefit } : null
  }
  return null
}
