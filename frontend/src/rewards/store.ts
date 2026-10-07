import { create } from 'zustand'
import type { LastHand } from '../net/protocol'

/** A finished poker hand staged on the table (spec F2 §7.2): the table draws it instead of the live hand. */
export interface PokerReveal {
  last: LastHand
  /** Board cards on the table (a run-out deals the rest one by one). */
  board: number
  /** Showdown cards turned face up on the seats. */
  flipped: boolean
  /** A board card dealt face down, waiting to turn (an all-in run-out); null when none. */
  pending?: number | null
  /** Winners lit, pots paid. */
  results: boolean
}

interface RewardState {
  /** The balance the plaque shows while a reward plays; null shows the real one. */
  held: number | null
  /** Kinds of the events played so far, in order (for tests and debugging). */
  played: string[]
  /** True while a staging plays or waits; the victory screen waits for the last round to finish. */
  busy: boolean
  /** The poker hand being staged on the table, or null for the live hand. */
  reveal: PokerReveal | null
  setHeld: (value: number | null) => void
  markPlayed: (kind: string) => void
  setBusy: (busy: boolean) => void
  setReveal: (reveal: PokerReveal | null) => void
  /** Moves the staging on (more board cards, the flip, the results); ignored when nothing is staged. */
  stepReveal: (step: Partial<Omit<PokerReveal, 'last'>>) => void
  reset: () => void
}

export const useRewardStore = create<RewardState>((set) => ({
  held: null,
  played: [],
  busy: false,
  reveal: null,
  setHeld: (held) => set({ held }),
  markPlayed: (kind) => set((s) => ({ played: [...s.played, kind] })),
  setBusy: (busy) => set({ busy }),
  setReveal: (reveal) => set({ reveal }),
  stepReveal: (step) => set((s) => (s.reveal ? { reveal: { ...s.reveal, ...step } } : {})),
  reset: () => set({ held: null, played: [], busy: false, reveal: null }),
}))
