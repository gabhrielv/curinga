import { create } from 'zustand'
import { parseEnvelope, type ErrorInfo } from '../net/errors'
import type { ActionPayload, ClientMessage, RunAction, RunResult, RunSnapshot, ServerMessage } from '../net/protocol'
import { RoomSocket, defaultWsUrl, type SocketFactory, type SocketStatus } from '../net/ws'
import { type MatchExtras, type MatchOver, type MatchSnapshot, snapshotOf, stillSignedIn } from './match'

interface RunOver { result: RunResult; seed: string; commit: string }

interface RunStore {
  status: SocketStatus | 'idle'
  closeCode: number | null
  run: RunSnapshot | null
  /** The fight at the table, kept with its end until the next one begins. */
  fight: MatchSnapshot | null
  fightOver: MatchOver | null
  extras: MatchExtras | null
  /** The end of the run, with the seed that shows it was not made up on the way. */
  over: RunOver | null
  /** A decision on the desk was sent and not answered yet. */
  waiting: boolean
  lastError: ErrorInfo | null
  connect(factory?: SocketFactory): void
  disconnect(): void
  /** A decision on the desk. */
  act(action: RunAction): void
  /** A decision in the fight. */
  play(action: ActionPayload): void
  clearError(): void
}

const EMPTY = { closeCode: null, run: null, fight: null, fightOver: null, extras: null, over: null, waiting: false, lastError: null }

let socket: RoomSocket | null = null

export const useRunStore = create<RunStore>((set, get) => {
  const handle = (msg: ServerMessage): void => {
    switch (msg.type) {
      case 'run_view': {
        const { run } = get()
        if (run && run.id === msg.run.id && run.version > msg.run.version) break
        set({ run: msg.run, waiting: false })
        break
      }
      case 'match_view': {
        const { fight, fightOver } = get()
        const next = snapshotOf(msg, fight, Date.now())
        if (!next) break
        const same = fight?.id === next.id
        set({ fight: next, fightOver: same ? fightOver : null, waiting: false })
        break
      }
      case 'match_over':
        set({ fightOver: { matchId: msg.match_id, result: msg.result, seed: msg.seed, commit: msg.commit }, extras: null })
        break
      case 'match_extras':
        set({ extras: { matchId: msg.match_id, analysis: msg.analysis } })
        break
      case 'run_over':
        set({ over: { result: msg.result, seed: msg.seed, commit: msg.commit }, waiting: false })
        break
      case 'error':
        set({ lastError: parseEnvelope(msg), waiting: false })
        break
      case 'room_state':
      case 'pong':
        break
    }
  }

  /** Whether it went out; if not, the player is told (the UI translates NETWORK). */
  const send = (message: ClientMessage): boolean => {
    const sent = socket?.send(message) ?? false
    set({ lastError: sent ? null : { code: 'NETWORK', message: 'not connected' } })
    return sent
  }

  return {
    status: 'idle',
    ...EMPTY,
    connect(factory) {
      socket?.close()
      set({ status: 'connecting', ...EMPTY })
      socket = new RoomSocket({
        url: defaultWsUrl(),
        hello: { type: 'join_run' },
        factory,
        onMessage: handle,
        // what was not answered when the line fell never will be: the run comes again with the join
        onStatus: (status, closeCode) => set({ status, closeCode: closeCode ?? null, ...(status === 'open' ? {} : { waiting: false }) }),
        checkSession: stillSignedIn,
      })
      socket.connect()
    },
    disconnect() {
      socket?.close()
      socket = null
      set({ status: 'idle', ...EMPTY })
    },
    act(action) {
      const { run, waiting } = get()
      if (!run || waiting) return
      set({ waiting: send({ type: 'run_action', expected_version: run.version, action }) })
    },
    play(action) {
      const { fight } = get()
      if (fight) send({ type: 'intent', match_id: fight.id, expected_version: fight.version, action })
    },
    clearError: () => set({ lastError: null }),
  }
})
