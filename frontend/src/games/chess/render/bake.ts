/** Baking the table's sprites off the main thread: each job ray-marches one piece or object
 * (bake.worker.ts) and comes back as textures the renderer lights every frame. */

export interface BakeJob {
  type: string // pawn | knight | bishop | rook | queen | king | clock | book | button
  pose: 'stand' | 'lie'
  scale: number // texels per board unit
  elev: number // the camera's elevation, in degrees
}

export interface BakedSprite {
  type: string
  pose: string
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

/** Bakes every job across a few workers; resolves to { 'king:stand': sprite, ... }. */
export function bakeAll(jobs: BakeJob[], onProgress?: (done: number) => void): Promise<Record<string, BakedSprite>> {
  const n = Math.max(1, Math.min(jobs.length, (navigator.hardwareConcurrency || 4) - 1, 6))
  const out: Record<string, BakedSprite> = {}
  const workers: Worker[] = []
  let next = 0, done = 0, failed = false
  return new Promise((resolve, reject) => {
    if (!jobs.length) { resolve(out); return }
    for (let k = 0; k < n; k++) {
      const w = new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module' })
      workers.push(w)
      const feed = () => {
        const job = failed ? undefined : jobs[next++]
        if (!job) { w.terminate(); return }
        w.postMessage(job)
      }
      w.onmessage = (e: MessageEvent<BakedSprite>) => {
        const s = e.data
        out[s.type + ':' + s.pose] = s
        done++
        onProgress?.(done / jobs.length)
        if (done === jobs.length) resolve(out)
        feed()
      }
      // one failed bake ends them all: the table falls back to the flat board
      w.onerror = (e) => { failed = true; for (const x of workers) x.terminate(); reject(e) }
      feed()
    }
  })
}
