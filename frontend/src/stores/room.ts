import { create } from 'zustand'
import { api, unwrap } from '../net/api'
import { ApiError, parseEnvelope, type ErrorInfo } from '../net/errors'
import type {
  ActionPayload,
  ClientMessage,
  MatchResult,
  MatchView,
  RoomConfig,
  RoomState,
  ServerMessage,
} from '../net/protocol'
import { RoomSocket, defaultWsUrl, type SocketFactory, type SocketStatus } from '../net/ws'

interface MatchSnapshot {
  id: string
  version: number
  seat: number | null
  view: MatchView
  /** seat -> epoch ms when that seat times out (visual countdown only; the server decides) */
  deadlines: Record<string, number>
}

interface MatchOver {
  matchId: string
  result: MatchResult
  seed: string
  commit: string
  replayUrl: string
}

interface RoomStore {
  status: SocketStatus | 'idle'
  closeCode: number | null
  room: RoomState | null
  match: MatchSnapshot | null
  over: MatchOver | null
  lastError: ErrorInfo | null
  /** When this client saw the table paused (epoch ms): its clocks stand still from then. */
  pausedAt: number | null
  connect(token: string, factory?: SocketFactory): void
  disconnect(): void
  takeSeat(seat: number): void
  leaveSeat(): void
  updateConfig(config: RoomConfig): void
  start(): void
  /** Stops the table's clocks and bots (spec §6, Pausa); anyone seated resumes. */
  pause(): void
  resume(): void
  act(action: ActionPayload): void
  closeRoom(): void
  clearError(): void
}

let socket: RoomSocket | null = null

/** False only when the server says the session is gone; unknown (server down) counts as signed in. */
async function stillSignedIn(): Promise<boolean> {
  try {
    await unwrap(api.GET('/api/me'))
    return true
  } catch (err) {
    return !(err instanceof ApiError && err.status === 401)
  }
}

export const useRoomStore = create<RoomStore>((set, get) => {
  const handle = (msg: ServerMessage): void => {
    switch (msg.type) {
      case 'room_state':
        set({ room: msg.room, pausedAt: msg.room.paused ? (get().pausedAt ?? Date.now()) : null })
        break
      case 'match_view': {
        const current = get().match
        if (current && current.id === msg.match_id && current.version > msg.version) break
        // A paused table's seconds left are counted from the moment it paused, so they never drift.
        const now = get().pausedAt ?? Date.now()
        const deadlines = Object.fromEntries(
          Object.entries(msg.deadlines ?? {}).map(([seat, seconds]) => [seat, now + seconds * 1000]),
        )
        set({
          match: { id: msg.match_id, version: msg.version, seat: msg.seat, view: msg.view, deadlines },
          over: current && current.id !== msg.match_id ? null : get().over,
        })
        break
      }
      case 'match_over':
        set({ over: { matchId: msg.match_id, result: msg.result, seed: msg.seed, commit: msg.commit, replayUrl: msg.replay_url } })
        break
      case 'error':
        set({ lastError: parseEnvelope(msg) })
        break
      case 'pong':
        break
    }
  }

  /** Sends now or tells the player it did not go out (the UI translates NETWORK). */
  const send = (message: ClientMessage): void => {
    if (!socket?.send(message)) set({ lastError: { code: 'NETWORK', message: 'not connected' } })
  }

  return {
    status: 'idle',
    closeCode: null,
    room: null,
    match: null,
    over: null,
    lastError: null,
    pausedAt: null,
    connect(token, factory) {
      socket?.close()
      set({ status: 'connecting', closeCode: null, room: null, match: null, over: null, lastError: null, pausedAt: null })
      socket = new RoomSocket({
        url: defaultWsUrl(),
        token,
        factory,
        onMessage: handle,
        onStatus: (status, closeCode) => set({ status, closeCode: closeCode ?? null }),
        checkSession: stillSignedIn,
      })
      socket.connect()
    },
    disconnect() {
      socket?.close()
      socket = null
      set({ status: 'idle', room: null, match: null, over: null, pausedAt: null })
    },
    takeSeat: (seat) => send({ type: 'take_seat', seat }),
    leaveSeat: () => send({ type: 'leave_seat' }),
    updateConfig: (config) => send({ type: 'update_config', config }),
    start: () => send({ type: 'start_match' }),
    pause: () => send({ type: 'pause_match' }),
    resume: () => send({ type: 'resume_match' }),
    closeRoom: () => send({ type: 'close_room' }),
    act(action) {
      const match = get().match
      if (!match) return
      send({ type: 'intent', match_id: match.id, expected_version: match.version, action })
    },
    clearError: () => set({ lastError: null }),
  }
})
