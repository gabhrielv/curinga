import { afterEach, describe, expect, it, vi } from 'vitest'
import { bakeAll, type BakeJob, type BakeType } from './bake'

/** A stand-in worker: answers each job with a tiny sprite, or fails on a job of scale 0. */
class FakeWorker {
  static all: FakeWorker[] = []
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: ((e: ErrorEvent) => void) | null = null
  onmessageerror: ((e: MessageEvent) => void) | null = null
  terminated = false
  jobs: BakeJob[] = []
  constructor() { FakeWorker.all.push(this) }
  postMessage(job: BakeJob) {
    this.jobs.push(job)
    queueMicrotask(() => {
      if (this.terminated) return
      if (job.scale === 0) this.onerror?.(new ErrorEvent('error', { message: 'bake failed', cancelable: true }))
      else this.onmessage?.(new MessageEvent('message', { data: { ...job, w: 1, h: 1, ax: 0, ay: 0, t0: new Uint8Array(4), t1: new Uint8Array(4), t2: null } }))
    })
  }
  terminate() { this.terminated = true }
}

const PIECES: BakeType[] = ['pawn', 'rook', 'knight', 'bishop', 'queen', 'king']
const job = (type: BakeType, scale = 200): BakeJob => ({ type, pose: 'stand', scale, elev: 46 })
const many = () => Array.from({ length: 24 }, (_, i) => job(PIECES[i % 6]!))
const tick = () => new Promise((r) => setTimeout(r, 0))

afterEach(() => { vi.unstubAllGlobals(); FakeWorker.all = [] })

describe('bakeAll', () => {
  it('bakes every job across the workers and reports the progress', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const progress: number[] = []
    const out = await bakeAll(['pawn', 'rook', 'king', 'queen'].map((t) => job(t as BakeType)), (k) => progress.push(k))
    expect(Object.keys(out).sort()).toEqual(['king:stand', 'pawn:stand', 'queen:stand', 'rook:stand'])
    expect(progress.at(-1)).toBe(1)
    expect(FakeWorker.all.every((w) => w.terminated)).toBe(true)
  })

  // Bug found while testing (18/10/2026): one failed bake rejected the table's start, and the other
  // workers went on baking the rest of the queue for nothing.
  it('stops every worker when one bake fails, with an error that says so', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const jobs = [job('pawn', 0), ...many()]
    await expect(bakeAll(jobs)).rejects.toThrow('bake: bake failed')
    await tick()
    expect(FakeWorker.all.every((w) => w.terminated)).toBe(true)
    expect(FakeWorker.all.reduce((n, w) => n + w.jobs.length, 0)).toBeLessThan(jobs.length)
  })

  // Found in review (18/10/2026): a table left mid-bake (or StrictMode's first mount) kept every
  // worker baking the whole queue.
  it('stops every worker when the table leaves mid-bake', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const leave = new AbortController()
    const progress: number[] = []
    const baking = bakeAll(many(), (k) => progress.push(k), leave.signal)
    leave.abort(new Error('left'))
    await expect(baking).rejects.toThrow('left')
    await tick()
    expect(FakeWorker.all.every((w) => w.terminated)).toBe(true)
    expect(progress).toEqual([]) // nothing reported after the stop
  })

  // Found while measuring (24/12/2026): six workers baking behind an open table took its frames.
  it('takes no more workers than it is told', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    vi.stubGlobal('navigator', { hardwareConcurrency: 8 })
    expect(Object.keys(await bakeAll(many(), undefined, undefined, 2))).toHaveLength(6)
    expect(FakeWorker.all).toHaveLength(2)
  })

  it('bakes nothing for a table already gone', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const gone = new AbortController()
    gone.abort()
    await expect(bakeAll(many(), undefined, gone.signal)).rejects.toBeTruthy()
    expect(FakeWorker.all).toEqual([])
  })
})
