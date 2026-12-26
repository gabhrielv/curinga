import { detectLocale } from '../i18n'
import type { SocketLike } from '../net/ws'
import type { FromWorker, ToWorker } from './messages'
import { localStatus, type LocalStatus } from './status'

// The page's end of the game with no server: what net/ asks of a server, asked of the worker.

/** With no byte for this long, the download has stopped. */
export const STALLED_MS = 45_000
/** What a socket whose server went away says. */
const GONE = 1006

interface Waiting {
  resolve(response: Response): void
  reject(error: Error): void
}

let worker: Worker | null = null
/** Asked while the game was starting: said to the worker once there is one. */
let early: ToWorker[] = []
let starting = false
/** This tab is the one that plays (navigator.locks), until another takes it or this one closes. */
let mine = false
let stalled: ReturnType<typeof setTimeout> | undefined
let last = 0 // the numbers of requests and of tables
const waiting = new Map<number, Waiting>()
const tables = new Map<number, LocalSocket>()

const over = () => ['failed', 'elsewhere', 'outdated'].includes(localStatus.getState().phase)
const gone = () => new TypeError('the game is not running')

/** Starts the game, or starts it again. */
async function begin(): Promise<void> {
  const steal = localStatus.getState().phase === 'elsewhere'
  end('loading')
  starting = true
  localStatus.setState({ progress: 0, saving: true })
  if (!(await takeTheGame(steal))) return end('elsewhere')
  if (!starting) return // it was over while we asked
  const started = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  worker = started
  started.onmessage = (event: MessageEvent<FromWorker>) => {
    if (worker === started) hear(event.data)
  }
  started.onerror = () => {
    if (worker === started) end('failed')
  }
  watch()
  const base = new URL(import.meta.env.BASE_URL, window.location.origin).href
  for (const message of [{ kind: 'start', base, locale: detectLocale() } as const, ...early]) started.postMessage(message)
  early = []
}

/** One tab plays at a time: two would write over each other's save. False when another one is playing. */
function takeTheGame(steal: boolean): Promise<boolean> {
  if (mine || !navigator.locks) return Promise.resolve(true) // an old browser, or a page that is not https
  return new Promise((resolve) => {
    navigator.locks
      .request('curinga', steal ? { steal: true } : { ifAvailable: true }, (lock) => {
        mine = lock !== null
        resolve(mine)
        return mine ? new Promise(() => {}) : undefined // held until the page closes
      })
      .catch(() => {
        mine = false // taken by another tab
        end('elsewhere')
      })
  })
}

/** Nobody is left waiting for a worker that is gone. */
function end(phase: LocalStatus['phase']): void {
  clearTimeout(stalled)
  worker?.terminate()
  worker = null
  starting = false
  early = []
  localStatus.setState({ phase })
  for (const one of waiting.values()) one.reject(gone())
  waiting.clear()
  for (const table of [...tables.values()]) table.shut(GONE)
}

function watch(): void {
  clearTimeout(stalled)
  stalled = setTimeout(() => end('failed'), STALLED_MS)
}

function tell(message: ToWorker): void {
  if (worker) worker.postMessage(message)
  else if (starting) early.push(message)
}

function hear(message: FromWorker): void {
  switch (message.kind) {
    case 'loading':
      if (localStatus.getState().phase !== 'loading') return // Stockfish, that comes later: nobody waits for it
      watch()
      return localStatus.setState({ progress: message.progress })
    case 'ready':
      clearTimeout(stalled)
      return localStatus.setState({ phase: 'ready', progress: 1 })
    case 'failed':
    case 'outdated':
      return end(message.kind)
    case 'saving':
      return localStatus.setState({ saving: message.ok })
    case 'answer': {
      const { id, status, body } = message
      const headers = { 'Content-Type': 'application/json' }
      waiting.get(id)?.resolve(new Response(status === 204 ? null : body, { status, headers }))
      waiting.delete(id)
      return
    }
    case 'opened':
      return tables.get(message.conn)?.opened()
    case 'said':
      return tables.get(message.conn)?.hear(message.text)
  }
}

/** The worker, started by whoever needs it first; false once it is over, until the person tries again. */
function running(): boolean {
  if (over()) return false
  if (!worker && !starting) void begin()
  return true
}

export async function localFetch(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const body = await request.text()
  if (!running()) throw gone()
  // a run or a match begins: from now on there is something to lose
  if (request.method === 'POST' && ['/api/runs', '/api/rooms'].includes(url.pathname)) void navigator.storage?.persist?.().catch(() => {})
  const id = (last += 1)
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    tell({ kind: 'request', id, method: request.method, path: url.pathname + url.search, body: body || null })
  })
}

class LocalSocket implements SocketLike {
  readyState = 0
  onopen: SocketLike['onopen'] = null
  onclose: SocketLike['onclose'] = null
  onmessage: SocketLike['onmessage'] = null
  private readonly conn = (last += 1)

  constructor() {
    if (running()) {
      tables.set(this.conn, this)
      tell({ kind: 'open', conn: this.conn })
    } else {
      queueMicrotask(() => this.shut(GONE)) // not before whoever opened it can listen
    }
  }

  send(text: string): void {
    tell({ kind: 'say', conn: this.conn, text })
  }

  close(code = 1000): void {
    if (this.readyState === 3) return
    tell({ kind: 'close', conn: this.conn })
    this.shut(code)
  }

  opened(): void {
    this.readyState = 1
    this.onopen?.(new Event('open'))
  }

  hear(text: string): void {
    this.onmessage?.(new MessageEvent('message', { data: text }))
  }

  /** As a WebSocket, it says that it closed after whoever closed it is done. */
  shut(code: number): void {
    if (this.readyState === 3) return
    this.readyState = 3
    tables.delete(this.conn)
    queueMicrotask(() => this.onclose?.(new CloseEvent('close', { code })))
  }
}

export const localSocket = (_url: string): SocketLike => new LocalSocket()

localStatus.setState({ retry: () => void begin() })
