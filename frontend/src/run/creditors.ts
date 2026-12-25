/** Who lends for a run, before there is one to ask the server about. The engine's own list
 * (backend/app/engine/run/creditors.py) is compared with this one in the tests. */

export interface Creditor {
  id: string
  /** Null: as many deals as I want. */
  slots: number | null
  limit: number
  card_percent: number
}

export const CREDITORS: Creditor[] = [
  { id: 'casa', slots: 5, limit: 50_000, card_percent: 100 },
  { id: 'banco', slots: 3, limit: 60_000, card_percent: 100 },
  { id: 'sociedade', slots: 7, limit: 45_000, card_percent: 100 },
  { id: 'agiota', slots: null, limit: 50_000, card_percent: 150 },
]

/** What the first card asked for costs in act 1. */
export const FIRST_CARD = 1000

/** The last Ascensão; past it comes the Infinito. */
export const ASCENSIONS = 10
