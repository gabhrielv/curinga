import type { ClientMessage, ServerMessage } from './protocol'

export interface SocketLike {
  readyState: number
  send(data: string): void
  close(code?: number): void
  onopen: ((ev: Event) => void) | null
  onclose: ((ev: CloseEvent) => void) | null
  onmessage: ((ev: MessageEvent) => void) | null
}

export type SocketFactory = (url: string) => SocketLike
export type SocketStatus = 'connecting' | 'open' | 'reconnecting' | 'closed'

const OPEN = 1
const BACKOFF_MS = [500, 1000, 2000, 4000, 8000]
const FATAL_CODES = new Set([4401, 4403])

export function defaultWsUrl(): string {
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${window.location.host}/ws`
}

/** One WebSocket per room page. Reconnects with backoff and re-joins the room. */
export class RoomSocket {
  private socket: SocketLike | null = null
  private attempt = 0
  private stopped = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private readonly url: string
  private readonly token: string
  private readonly factory: SocketFactory
  private readonly onMessage: (msg: ServerMessage) => void
  private readonly onStatus: (status: SocketStatus, closeCode?: number) => void

  constructor(opts: {
    url: string
    token: string
    factory?: SocketFactory
    onMessage: (msg: ServerMessage) => void
    onStatus: (status: SocketStatus, closeCode?: number) => void
  }) {
    this.url = opts.url
    this.token = opts.token
    this.factory = opts.factory ?? ((url) => new WebSocket(url) as unknown as SocketLike)
    this.onMessage = opts.onMessage
    this.onStatus = opts.onStatus
  }

  connect(): void {
    this.stopped = false
    this.open()
  }

  send(message: ClientMessage): boolean {
    if (this.socket?.readyState !== OPEN) return false
    this.socket.send(JSON.stringify(message))
    return true
  }

  close(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.socket?.close(1000)
    this.socket = null
    this.onStatus('closed')
  }

  private open(): void {
    this.onStatus(this.attempt === 0 ? 'connecting' : 'reconnecting')
    const socket = this.factory(this.url)
    this.socket = socket
    socket.onopen = () => {
      this.attempt = 0
      this.onStatus('open')
      socket.send(JSON.stringify({ type: 'join_room', token: this.token } satisfies ClientMessage))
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
      if (this.stopped) return
      if (FATAL_CODES.has(event.code)) {
        this.stopped = true
        this.onStatus('closed', event.code)
        return
      }
      const delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)]!
      this.attempt += 1
      this.onStatus('reconnecting')
      this.timer = setTimeout(() => this.open(), delay)
    }
  }
}
