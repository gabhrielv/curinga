import { create } from 'zustand'

interface RewardState {
  /** The balance the plaque shows while a reward plays; null shows the real one. */
  held: number | null
  /** Kinds of the events played so far, in order (for tests and debugging). */
  played: string[]
  setHeld: (value: number | null) => void
  markPlayed: (kind: string) => void
  reset: () => void
}

export const useRewardStore = create<RewardState>((set) => ({
  held: null,
  played: [],
  setHeld: (held) => set({ held }),
  markPlayed: (kind) => set((s) => ({ played: [...s.played, kind] })),
  reset: () => set({ held: null, played: [] }),
}))
