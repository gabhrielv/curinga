import { afterEach, describe, expect, it, vi } from 'vitest'
import { bakeAll, type BakeJob } from './bake'

/** A stand-in worker: answers each job with a tiny sprite, or fails on the job named "broken". */
class FakeWorker {
  static all: FakeWorker[] = []
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: ((e: ErrorEvent) => void) | null = null
  terminated = false
  jobs: BakeJob[] = []
  constructor() { FakeWorker.all.push(this) }
  postMessage(job: BakeJob) {
    this.jobs.push(job)
    queueMicrotask(() => {
      if (this.terminated) return
      if (job.type === 'broken') this.onerror?.(new ErrorEvent('error', { message: 'bake failed' }))
      else this.onmessage?.(new MessageEvent('message', { data: { ...job, w: 1, h: 1, ax: 0, ay: 0, t0: new Uint8Array(4), t1: new Uint8Array(4), t2: null } }))
    })
  }
  terminate() { this.terminated = true }
}

const job = (type: string): BakeJob => ({ type, pose: 'stand', scale: 200, elev: 46 })

afterEach(() => { vi.unstubAllGlobals(); FakeWorker.all = [] })

describe('bakeAll', () => {
  it('bakes every job across the workers and reports the progress', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const progress: number[] = []
    const out = await bakeAll(['pawn', 'rook', 'king', 'queen'].map(job), (k) => progress.push(k))
    expect(Object.keys(out).sort()).toEqual(['king:stand', 'pawn:stand', 'queen:stand', 'rook:stand'])
    expect(progress.at(-1)).toBe(1)
    expect(FakeWorker.all.every((w) => w.terminated)).toBe(true)
  })

  // Bug found while testing (18/10/2026): one failed bake rejected the table's start, and the other
  // workers went on baking the rest of the queue for nothing.
  it('stops every worker when one bake fails', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const jobs = ['broken', ...Array.from({ length: 20 }, (_, i) => 'pawn' + i)].map(job)
    await expect(bakeAll(jobs)).rejects.toBeTruthy()
    await new Promise((r) => setTimeout(r, 0))
    expect(FakeWorker.all.every((w) => w.terminated)).toBe(true)
    const baked = FakeWorker.all.reduce((n, w) => n + w.jobs.length, 0)
    expect(baked).toBeLessThan(jobs.length)
  })
})
