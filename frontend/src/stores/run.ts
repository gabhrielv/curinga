import { create } from 'zustand'
import { parseEnvelope, type ErrorInfo } from '../net/errors'
import type { ActionPayload, ClientMessage, RunAction, RunResult, RunSnapshot, RunView, ServerMessage } from '../net/protocol'
import { RoomSocket, defaultWsUrl, type SocketFactory, type SocketStatus } from '../net/ws'
import { type MatchExtras, type MatchOver, type MatchSnapshot, snapshotOf, stillSignedIn } from './match'

interface RunOver { result: RunResult; seed: string; commit: string }

interface RunStore {
  status: SocketStatus | 'idle'
  closeCode: number | null
  run: RunSnapshot | null
  /** The account has no run going on. */
  none: boolean
  /** The fight at the table, kept with its end until I leave it. */
  fight: MatchSnapshot | null
  /** One that began before I left the last (a boss drawn with is fought again at once): it waits for me. */
  next: MatchSnapshot | null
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
  /** From a finished fight back to the desk. */
  leaveFight(): void
  /** To the fight that waits, if one does. */
  sitDown(): void
  clearError(): void
}

const EMPTY = { closeCode: null, run: null, none: false, fight: null, next: null, fightOver: null, extras: null, over: null, waiting: false, lastError: null }

let socket: RoomSocket | null = null
/** The line is new and the run has not come through it yet. */
let joining = false

const finished = (fight: MatchSnapshot | null) => fight?.view.phase === 'over'

/** A run given up has no last view of its own: this one, closed. */
const closed = (view: RunView, { won, act, debt }: RunResult): RunView =>
  view.phase === 'over' ? view : { ...view, phase: 'over', paper: {}, won, act, debt, settled: {}, legal: [], open: [] }

export const useRunStore = create<RunStore>((set, get) => {
  const handle = (msg: ServerMessage): void => {
    switch (msg.type) {
      case 'run_view': {
        const { run, fight } = get()
        // an end sends the run before the fight's last view; a join sends the run as it is now, so a
        // fight still open here and not there ended while I was away
        const gone = joining && msg.run.view.phase !== 'fight' && !finished(fight)
        joining = false
        if (gone) set({ fight: null })
        if (run && run.id === msg.run.id && run.version > msg.run.version) break
        set({ run: msg.run, none: false, waiting: false })
        break
      }
      case 'match_view': {
        const { fight, next, fightOver } = get()
        const same = fight?.id === msg.match_id
        if (!same && (finished(fight) || next?.id === msg.match_id)) {
          set({ next: snapshotOf(msg, next, Date.now()) ?? next })
          break
        }
        const now = snapshotOf(msg, fight, Date.now())
        if (now) set({ fight: now, fightOver: same ? fightOver : null, waiting: false })
        break
      }
      case 'match_over':
        set({ fightOver: { matchId: msg.match_id, result: msg.result, seed: msg.seed, commit: msg.commit }, extras: null })
        break
      case 'match_extras':
        set({ extras: { matchId: msg.match_id, analysis: msg.analysis } })
        break
      case 'run_over': {
        const { run, fight } = get()
        set({
          over: { result: msg.result, seed: msg.seed, commit: msg.commit }, waiting: false,
          run: run && { ...run, view: closed(run.view, msg.result) },
          fight: finished(fight) ? fight : null, next: null,
        })
        break
      }
      case 'error': {
        const error = parseEnvelope(msg)
        set(error?.code === 'RUN_NOT_FOUND' ? { none: true, waiting: false } : { lastError: error, waiting: false })
        break
      }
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
        onStatus: (status, closeCode) => {
          joining = status === 'open'
          set({ status, closeCode: closeCode ?? null, ...(status === 'open' ? {} : { waiting: false }) })
        },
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
    leaveFight: () => set({ fight: null, fightOver: null, extras: null }),
    sitDown() {
      const { fight, next } = get()
      if (!fight && next) set({ fight: next, next: null })
    },
    clearError: () => set({ lastError: null }),
  }
})
