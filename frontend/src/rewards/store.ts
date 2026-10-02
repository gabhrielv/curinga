import { create } from 'zustand'

interface RewardState {
  /** The balance the plaque shows while a reward plays; null shows the real one. */
  held: number | null
  /** Kinds of the events played so far, in order (for tests and debugging). */
  played: string[]
  /** True while a staging plays or waits; the victory screen waits for the last round to finish. */
  busy: boolean
  setHeld: (value: number | null) => void
  markPlayed: (kind: string) => void
  setBusy: (busy: boolean) => void
  reset: () => void
}

export const useRewardStore = create<RewardState>((set) => ({
  held: null,
  played: [],
  busy: false,
  setHeld: (held) => set({ held }),
  markPlayed: (kind) => set((s) => ({ played: [...s.played, kind] })),
  setBusy: (busy) => set({ busy }),
  reset: () => set({ held: null, played: [], busy: false }),
}))
