import { create } from 'zustand'

/** How the game in the browser is doing. transport.ts keeps it; it stands apart so that the pages may
 * read it without bringing the worker into the build for the server. */
export interface LocalStatus {
  /** 'elsewhere': another tab is playing. 'outdated': there is a newer game than this page. */
  phase: 'loading' | 'ready' | 'failed' | 'elsewhere' | 'outdated'
  /** How much of the download is done, from 0 to 1. */
  progress: number
  /** False when this browser is not keeping the game. */
  saving: boolean
  /** Starts again; from 'elsewhere', it takes the game from the other tab. */
  retry(): void
}

export const localStatus = create<LocalStatus>()(() => ({ phase: 'loading', progress: 0, saving: true, retry: () => {} }))
