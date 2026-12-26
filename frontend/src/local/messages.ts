/** What the page and the worker say to each other. */
export type ToWorker =
  | { kind: 'start'; base: string; locale: 'pt-BR' | 'en' }
  | { kind: 'request'; id: number; method: string; path: string; body: string | null }
  | { kind: 'open'; conn: number }
  | { kind: 'say'; conn: number; text: string }
  | { kind: 'close'; conn: number }

export type FromWorker =
  | { kind: 'loading'; progress: number }
  | { kind: 'ready' }
  /** Python did not load, or broke: this worker is of no more use. */
  | { kind: 'failed' }
  /** There is a newer game than this page's: it wrote the save, or its files took the place of ours. */
  | { kind: 'outdated' }
  | { kind: 'saving'; ok: boolean }
  | { kind: 'answer'; id: number; status: number; body: string }
  | { kind: 'opened'; conn: number }
  | { kind: 'said'; conn: number; text: string }
