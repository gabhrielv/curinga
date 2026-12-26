import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stockfishAt } from './stockfish'

class FakeWorker {
  static all: FakeWorker[] = []
  said: string[] = []
  ended = false
  onmessage: ((event: { data: string }) => void) | null = null
  onerror: ((event: { preventDefault(): void }) => void) | null = null
  readonly url: string
  constructor(url: string) {
    this.url = url
    FakeWorker.all.push(this)
  }
  postMessage(line: string) {
    this.said.push(line)
  }
  terminate() {
    this.ended = true
  }
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('the worker that carries Stockfish', () => {
  const fetched = vi.fn(async (_url: string) => new Response('file'))
  beforeEach(() => {
    FakeWorker.all = []
    fetched.mockReset().mockImplementation(async () => new Response('file'))
    vi.stubGlobal('Worker', FakeWorker)
    vi.stubGlobal('fetch', fetched)
  })
  afterEach(() => vi.unstubAllGlobals())
  const FILES = ['http://x/curinga/local/stockfish/sf.js', 'http://x/curinga/local/stockfish/sf.wasm'] as const

  it('is downloaded when it is first asked for, and once', async () => {
    const open = stockfishAt(...FILES)
    expect(fetched).not.toHaveBeenCalled()
    open(vi.fn()).stop()
    open(vi.fn())
    await settled()
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([...FILES])
    expect(FakeWorker.all.map((worker) => worker.url)).toEqual([FILES[0]]) // the stopped one never began
  })

  it('says what was told while it came, in order, and what it answers', async () => {
    const hear = vi.fn()
    const engine = stockfishAt(...FILES)(hear)
    engine.send('uci')
    engine.send('isready')
    await settled()
    engine.send('go movetime 300')
    const worker = FakeWorker.all[0]!
    expect(worker.said).toEqual(['uci', 'isready', 'go movetime 300'])
    worker.onmessage?.({ data: 'uciok' })
    worker.onmessage?.({ data: 'info depth 1\nbestmove e2e4' })
    expect(hear.mock.calls).toEqual([['uciok'], ['info depth 1'], ['bestmove e2e4']])
    engine.stop()
    expect(worker.ended).toBe(true)
    worker.onmessage?.({ data: 'bestmove a2a3' })
    expect(hear).toHaveBeenCalledTimes(3)
  })

  it('tells that it broke, and a download that failed is tried again', async () => {
    fetched.mockRejectedValueOnce(new Error('offline'))
    const open = stockfishAt(...FILES)
    const hear = vi.fn()
    open(hear)
    await settled()
    expect(hear.mock.calls).toEqual([[undefined]])
    expect(FakeWorker.all).toHaveLength(0)
    const again = vi.fn()
    open(again)
    await settled()
    FakeWorker.all[0]!.onerror?.({ preventDefault: () => {} })
    expect(again.mock.calls).toEqual([[undefined]])
  })
})
