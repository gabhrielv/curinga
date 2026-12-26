import type { ClientMessage, ServerMessage } from './protocol'
import { server } from './server'

export interface SocketLike {
  readyState: number
  send(data: string): void
  close(code?: number): void
  onopen: ((ev: Event) => void) | null
  onclose: ((ev: CloseEvent) => void) | null
  onmessage: ((ev: MessageEvent) => void) | null
}

export type SocketFactory = (url: string) => SocketLike
/**
 * 'unreachable' is a hint for the UI ("can't reach the table, still trying"): several attempts in
 * a row never opened. It is never terminal; the socket keeps retrying at the backoff cap.
 */
export type SocketStatus = 'connecting' | 'open' | 'reconnecting' | 'closed' | 'unreachable'

const OPEN = 1
/** Backoff steps; each wait is drawn between half and all of the step, so clients spread out. */
const BACKOFF_MS = [500, 1000, 2000, 4000, 8000]
const FATAL_CODES = new Set([4401, 4403])
/** A connection that stayed open this long was healthy: the backoff starts over. */
const STABLE_MS = 5000
/** Attempts in a row that never opened before the status says 'unreachable'. */
const UNREACHABLE_AFTER = 3
/** Reported when an attempt failed because the session is gone, exactly like a real 4401. */
const SIGNED_OUT = 4401
/** A ping this often keeps idle proxies and phone networks from dropping a quiet table. */
const HEARTBEAT_MS = 25_000

export function defaultWsUrl(): string {
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${window.location.host}/ws`
}

/** One WebSocket per page of a room or of a run. Reconnects with backoff, and joins again each time. */
export class RoomSocket {
  private socket: SocketLike | null = null
  private attempt = 0
  private unopened = 0
  private stopped = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private heartbeat: ReturnType<typeof setInterval> | null = null
  private readonly url: string
  private readonly hello: ClientMessage
  private readonly factory: SocketFactory
  private readonly onMessage: (msg: ServerMessage) => void
  private readonly onStatus: (status: SocketStatus, closeCode?: number) => void
  private readonly checkSession: () => Promise<boolean>

  constructor(opts: {
    url: string
    /** What it says as soon as it opens, on every connection: which room, or my run. */
    hello: ClientMessage
    factory?: SocketFactory
    onMessage: (msg: ServerMessage) => void
    onStatus: (status: SocketStatus, closeCode?: number) => void
    /**
     * Asked after an attempt that never opened: false means the session is gone. A handshake
     * the server refuses (no session, foreign Origin) reaches a browser as a plain 1006, the
     * same code as a server that is simply down, so the socket cannot tell them apart alone.
     */
    checkSession?: () => Promise<boolean>
  }) {
    this.url = opts.url
    this.hello = opts.hello
    this.factory = opts.factory ?? ((url) => server.socket(url))
    this.onMessage = opts.onMessage
    this.onStatus = opts.onStatus
    this.checkSession = opts.checkSession ?? (async () => true)
  }

  connect(): void {
    this.stopped = false
    window.addEventListener('online', this.wake)
    document.addEventListener('visibilitychange', this.wake)
    this.open()
  }

  send(message: ClientMessage): boolean {
    if (this.socket?.readyState !== OPEN) return false
    this.socket.send(JSON.stringify(message))
    return true
  }

  close(): void {
    this.stop()
    this.socket?.close(1000)
    this.socket = null
    this.onStatus('closed')
  }

  private stop(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.stopHeartbeat()
    window.removeEventListener('online', this.wake)
    document.removeEventListener('visibilitychange', this.wake)
  }

  /** Back online, or the tab is visible again (phone unlocked): retry now, not after the backoff. */
  private readonly wake = (): void => {
    if (this.stopped || this.timer === null || document.visibilityState === 'hidden') return
    clearTimeout(this.timer)
    this.open()
  }

  private open(): void {
    this.timer = null
    this.onStatus(this.attempt === 0 ? 'connecting' : this.retryStatus())
    const socket = this.factory(this.url)
    this.socket = socket
    let openedAt: number | null = null
    socket.onopen = () => {
      openedAt = Date.now()
      this.unopened = 0
      this.onStatus('open')
      socket.send(JSON.stringify(this.hello))
      this.stopHeartbeat()
      this.heartbeat = setInterval(() => this.send({ type: 'ping' }), HEARTBEAT_MS)
    }
    socket.onmessage = (event) => {
      let message: ServerMessage
      try {
        message = JSON.parse(String(event.data)) as ServerMessage
      } catch {
        return // malformed frame; only parsing is guarded, handler bugs must surface
      }
      this.onMessage(message)
    }
    socket.onclose = (event) => {
      this.stopHeartbeat()
      if (this.stopped) return
      if (FATAL_CODES.has(event.code)) {
        this.stop()
        this.onStatus('closed', event.code)
        return
      }
      if (openedAt !== null) {
        if (Date.now() - openedAt >= STABLE_MS) this.attempt = 0
        this.retry()
        return
      }
      this.unopened += 1
      void this.retryIfSignedIn()
    }
  }

  private stopHeartbeat(): void {
    if (this.heartbeat) clearInterval(this.heartbeat)
    this.heartbeat = null
  }

  private async retryIfSignedIn(): Promise<void> {
    const signedIn = await this.checkSession()
    if (this.stopped) return // the page left while we were asking
    if (!signedIn) {
      this.stop()
      this.onStatus('closed', SIGNED_OUT)
      return
    }
    this.retry()
  }

  private retry(): void {
    const step = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)]!
    const delay = step * (0.5 + Math.random() / 2)
    this.attempt += 1
    this.onStatus(this.retryStatus())
    this.timer = setTimeout(() => this.open(), delay)
  }

  private retryStatus(): SocketStatus {
    return this.unopened >= UNREACHABLE_AFTER ? 'unreachable' : 'reconnecting'
  }
}
