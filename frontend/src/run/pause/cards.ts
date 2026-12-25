import type { ReactNode } from 'react'

/** How a game shows its own chaos cards to the house's papers: the pause never names one. */
export interface HouseCards {
  name: (id: string) => string
  /** Its whole rule. */
  rule: (id: string) => string
  /** What it does in a sentence or two, for the cards the house offers side by side. */
  brief: (id: string) => string
  /** The card itself, `width` px wide. */
  picture: (id: string, width: number) => ReactNode
  /** The back every one of them is dealt with. */
  back: (width: number) => ReactNode
}

/** A card improved by a deal is still that card. */
export const plainId = (id: string) => id.replace(/\+$/, '')
