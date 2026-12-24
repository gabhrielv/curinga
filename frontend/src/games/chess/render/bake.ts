/** Baking the table's sprites off the main thread: each job ray-marches one piece or object
 * (bake.worker.ts) and comes back as textures the renderer lights every frame. */

/** The models the baker knows: the pieces (the last three come with a card), what a card builds on a square,
 * and the table's objects. */
export type BakeType = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king' | 'chancellor' | 'archbishop' | 'amazon'
  | 'wall' | 'armorF' | 'armorB' | 'clock' | 'book' | 'button'

export interface BakeJob {
  type: BakeType
  pose: 'stand' | 'lie'
  scale: number // texels per board unit
  elev: number // the camera's elevation, in degrees
}

export interface BakedSprite {
  type: BakeType
  pose: 'stand' | 'lie'
  scale: number
  elev: number
  w: number
  h: number
  ax: number
  ay: number
  t0: Uint8Array
  t1: Uint8Array
  t2: Float32Array | null
}

/** Bakes every job across a few workers (`most` at once); resolves to { 'king:stand': sprite, ... }. A failed
 * bake or the signal's abort (the table left mid-bake) stops every worker and rejects. */
export function bakeAll(jobs: BakeJob[], onProgress?: (done: number) => void, signal?: AbortSignal, most = 6): Promise<Record<string, BakedSprite>> {
  const n = Math.max(1, Math.min(jobs.length, (navigator.hardwareConcurrency || 4) - 1, most))
  const out: Record<string, BakedSprite> = {}
  const workers: Worker[] = []
  let next = 0, done = 0, stopped = false
  return new Promise((resolve, reject) => {
    const stop = (why: unknown) => {
      if (stopped) return
      stopped = true
      for (const x of workers) x.terminate()
      signal?.removeEventListener('abort', onAbort)
      reject(why)
    }
    const onAbort = () => stop(signal?.reason ?? new Error('bake: aborted'))
    if (signal?.aborted) { onAbort(); return }
    if (!jobs.length) { resolve(out); return }
    signal?.addEventListener('abort', onAbort)
    for (let k = 0; k < n; k++) {
      const w = new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module' })
      workers.push(w)
      const feed = () => {
        const job = stopped ? undefined : jobs[next++]
        if (!job) { w.terminate(); return }
        w.postMessage(job)
      }
      w.onmessage = (e: MessageEvent<BakedSprite>) => {
        if (stopped) return
        const s = e.data
        out[s.type + ':' + s.pose] = s
        done++
        onProgress?.(done / jobs.length)
        if (done === jobs.length) { signal?.removeEventListener('abort', onAbort); resolve(out) }
        feed()
      }
      // one failed bake ends them all: the table falls back to the flat board
      w.onerror = (e) => { e.preventDefault(); stop(new Error('bake: ' + (e.message || 'the worker failed'))) }
      w.onmessageerror = () => stop(new Error('bake: a sprite could not be read'))
      feed()
    }
  })
}
