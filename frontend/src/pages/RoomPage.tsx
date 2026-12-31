import { lazy, Suspense, useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { useMe } from '../app/session'
import { play } from '../audio/sfx'
import { BevelButton } from '../design/BevelButton'
import { FIELD } from '../design/fields'
import { FrozenClock } from '../design/useSecondsLeft'
import { Panel } from '../design/Panel'
import { PHONE } from '../design/phone'
import { useMedia } from '../design/useMedia'
import { hasWebGL2 } from '../design/webgl'
import { PauseVeil } from '../games/PauseVeil'
import { isRoomToken } from '../games/blackjack/links'
import { seatNames } from '../games/names'
import { verifyCommit } from '../net/verify'
import { RoomConfigForm } from '../games/RoomConfigForm'
import { TableLoading } from '../games/TableLoading'
import { useRewardStore } from '../rewards/store'
import { useRoomStore } from '../stores/room'
import { ChunkBoundary } from '../app/ChunkBoundary'
import type { RoomConfig } from '../games/config'
import { LOCAL } from '../local/flag'
import { LocalLobby, NoMatch } from '../local/LocalLobby'
import { rememberTable } from '../local/table'
import type { RoomState } from '../net/protocol'

// the chess table (WebGL scene, shaders, the openings) loads only when a chess match is on
const ChessTable = lazy(() => import('../games/chess/ChessTable').then((m) => ({ default: m.ChessTable })))
const PokerTable = lazy(() => import('../games/poker/PokerTable').then((m) => ({ default: m.PokerTable })))
// what follows brings the run's pause, GSAP and the confetti along: never in the hub's first load
const BlackjackTable = lazy(() => import('../games/blackjack/BlackjackTable').then((m) => ({ default: m.BlackjackTable })))
const loadVictory = () => import('../rewards/VictoryScreen').then((m) => ({ default: m.VictoryScreen }))
const VictoryScreen = lazy(loadVictory)
// the 21's engine table (the kit, GSAP) loads only on a phone that draws WebGL 2
const BlackjackEngineTable = lazy(() => import('../games/blackjack/BlackjackEngineTable').then((m) => ({ default: m.BlackjackEngineTable })))

export function RoomPage() {
  const { token = '' } = useParams()
  return isRoomToken(token) ? <Room token={token} /> : <InvalidRoomLink />
}

function InvalidRoomLink() {
  const { t } = useTranslation()
  return (
    <Panel className="mx-auto mt-6 flex max-w-sm flex-col gap-3">
      <h1 className="font-display text-2xl tracking-wide">{t('room.invalidLink')}</h1>
      <p className="text-ivory-dim">{t('room.invalidLinkBody')}</p>
      <Link to="/" className="inline-flex min-h-11 items-center font-display tracking-wide underline underline-offset-4">
        {t('notFound.back')}
      </Link>
    </Panel>
  )
}

function Room({ token }: { token: string }) {
  const { t } = useTranslation()
  const id = useId()
  const { data: me } = useMe()
  const store = useRoomStore()
  const [editing, setEditing] = useState(false)
  const [copied, setCopied] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [verified, setVerified] = useState<{ matchId: string; ok: boolean } | null>(null)
  // A finished engine table (chess, poker) stays on screen until its player goes back to the room.
  /** The match whose finished table was closed. */
  const [tableClosed, setTableClosed] = useState<string | null>(null)
  const staging = useRewardStore((s) => s.busy)
  const phone = useMedia(PHONE)

  useEffect(() => {
    useRoomStore.getState().connect(token)
    return () => useRoomStore.getState().disconnect()
  }, [token])

  // P pauses and resumes (spec §6, Pausa), for whoever sits in the running match, unless typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'p' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      const el = e.target instanceof HTMLElement ? e.target : null
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return
      const s = useRoomStore.getState()
      if (!s.room?.match || s.room.match.finished || s.match === null || s.match.seat === null) return
      if (s.room.paused) s.resume()
      else s.pause()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // fetched while the match is played, so that the ceremony does not wait for the network at its end
  const matchId = store.match?.id
  useEffect(() => {
    if (matchId) loadVictory().catch(() => {}) // asked for again when it is shown
  }, [matchId])

  const over = store.over
  const mySeat = me ? store.room?.match?.seats.findIndex((s) => s.user_id === me.id) ?? -1 : -1
  const youWon = Boolean(over && mySeat >= 0 && over.result.winners.includes(mySeat))
  // The victory screen waits for the last round's staging, and a rematch clears `over`.
  const showVictory = Boolean(over && youWon && !staging && dismissed !== over.matchId)
  useEffect(() => {
    // Winners get the victory screen's own sequence; everyone else hears the match end.
    if (over && !youWon) play('lose')
  }, [over, youWon])
  useEffect(() => {
    // The seed is revealed only now: the browser checks it against the commitment published at
    // the start, so nobody has to trust the server's word for it.
    if (!over || LOCAL) return // with no server there is nobody to check
    let live = true
    void verifyCommit(over.seed, over.matchId, over.commit).then((ok) => {
      if (live) setVerified({ matchId: over.matchId, ok })
    })
    return () => { live = false }
  }, [over])

  const navigate = useNavigate()
  const { pathname, state } = useLocation()
  const { room, takeSeat, updateConfig, start } = store
  /** With no server: I sit down, and the match is on. */
  const playNow = (config?: RoomConfig) => {
    if (config) updateConfig(config)
    if (room && !room.lobby.some((seat) => seat?.user_id === me?.id)) takeSeat(0)
    start()
  }
  const startNow = LOCAL && (state as { start?: boolean } | null)?.start === true && room !== null && me !== undefined
  useEffect(() => {
    if (LOCAL) rememberTable(token)
  }, [token])
  useEffect(() => {
    if (!startNow) return
    navigate(pathname, { replace: true, state: null }) // a reload does not start another
    if (!room?.match) playNow()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startNow])

  if (store.closeCode === 4401) {
    return (
      <Panel className="mx-auto mt-6 flex max-w-sm flex-col gap-3">
        <p>{t('errors.UNAUTHENTICATED')}</p>
        <Link to={`/entrar?next=${encodeURIComponent(`/r/${token}`)}`} className="font-display underline underline-offset-4">
          {t('auth.login')}
        </Link>
      </Panel>
    )
  }
  if (store.status === 'unreachable') {
    return (
      <Panel className="mx-auto mt-6 flex max-w-sm flex-col gap-3">
        <p role="alert">{t('room.unreachable')}</p>
        <BevelButton onClick={() => useRoomStore.getState().connect(token)}>{t('room.retry')}</BevelButton>
      </Panel>
    )
  }

  if (LOCAL && !room && store.lastError) return <NoMatch />
  if (!room) return <p className="font-display tracking-wide">{t('common.loading')}</p>
  if (room.closed) return <Panel>{t('room.closed')}</Panel>

  const isHost = me?.id === room.host_id
  const match = room.match
  const running = match !== null && !match.finished
  const names = match ? seatNames(match.seats, t) : []
  // The server's names are a fallback: the table's names translate bot personalities.
  const podiumName = (seat: number) =>
    (over && names.length === over.result.seats.length ? names[seat] : over?.result.seats[seat]) ?? `#${seat + 1}`
  const paused = running ? room.paused ?? null : null
  const seated = running && store.match !== null && store.match.seat !== null
  const act = seated && !paused ? store.act : undefined
  const pauseButton = seated && !paused
    ? <BevelButton size="sm" variant="secondary" onClick={store.pause}>{t('room.pause.pause')}</BevelButton>
    : null
  const url = `${window.location.origin}/r/${token}`
  const check = over && verified?.matchId === over.matchId ? verified.ok : null
  // There are no spectators: whoever has no seat in the running match waits for the next one.
  const waitingForNext = running && mySeat < 0
  // The 21 plays on the engine table on a phone that draws WebGL 2 (spec 2026-11-09 §5.1); turning the
  // phone swaps the tables, and the new one starts from the view as it is.
  const engine21 = room.game === 'blackjack' && phone && hasWebGL2()
  const veil = paused && (
    <PauseVeil key={`${paused.by}-${store.pausedAt}`} name={paused.name} mine={paused.by === me?.id}
      resumeIn={paused.resume_in} onResume={seated ? store.resume : undefined} />
  )

  return (
    <div className="flex flex-col gap-4">
      {store.lastError && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-lg bg-bordeaux/90 px-3 py-1 text-sm">
          <span>{t(`errors.${store.lastError.code}`, { defaultValue: store.lastError.message })}</span>
          <button type="button" aria-label={t('common.dismiss')} onClick={store.clearError}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md font-display text-lg hover:bg-black/20">
            <span aria-hidden>×</span>
          </button>
        </div>
      )}
      {store.status === 'reconnecting' && <p className="text-sm text-ivory-dim">{t('room.reconnecting')}</p>}
      {waitingForNext && <Panel><p role="status">{t('room.inProgress')}</p></Panel>}

      {!running && (
        <>
          {over && (
            <Panel tone="boss">
              <h2 className="font-display text-2xl tracking-wide text-ceremony">{t('room.podium')}</h2>
              <ol className="mt-2 flex flex-col gap-1">
                {Object.entries(over.result.scores).sort((a, b) => b[1] - a[1]).map(([seat, chips]) => (
                  <li key={seat} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate font-display">
                      {over.result.winners.includes(Number(seat)) && (
                        <>
                          <span aria-hidden className="text-ceremony">♛︎ </span>
                          <span className="sr-only">{t('room.winner')}: </span>
                        </>
                      )}
                      <span data-testid="podium-name">{podiumName(Number(seat))}</span>
                    </span>
                    {' '}<span className="shrink-0 font-bold tabular-nums">{t('room.chips', { count: chips })}</span>
                  </li>
                ))}
              </ol>
              {!LOCAL && <><p role="status" className="mt-3 text-sm">
                {check === null ? '…' : check ? `✓ ${t('room.verified')}` : `✗ ${t('room.notVerified')}`}
              </p>
              <details className="mt-1 text-xs text-ivory-dim">
                <summary className="min-h-11 cursor-pointer content-center">{t('room.seedAndCommit')}</summary>
                <code translate="no" className="block break-all">{over.seed}</code>
                <code translate="no" className="block break-all">{over.commit}</code>
              </details></>}
            </Panel>
          )}
          {LOCAL ? <LocalLobby config={room.config} over={over !== null} onPlay={playNow} /> : <Panel className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-link`} className="text-sm font-semibold">{t('room.share')}</label>
              <div className="flex gap-2">
                <input id={`${id}-link`} readOnly value={url} className={`${FIELD} flex-1 text-xs`} />
                <BevelButton size="sm" variant="secondary" onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true))}>
                  {copied ? t('common.copied') : t('common.copy')}
                </BevelButton>
              </div>
            </div>
            <ul className="grid gap-2 sm:grid-cols-2">
              {room.lobby.map((seat, index) => (
                <li key={index} className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-gold/30 bg-room-raised px-3 py-2">
                  <span className="min-w-0 truncate font-display">
                    {index + 1}. {seat ? seat.name : t('room.empty')}
                    {seat && !seat.connected && <span className="ml-2 text-xs text-ivory-dim">({t('room.offline')})</span>}
                  </span>
                  {seat === null && <BevelButton size="sm" variant="secondary" onClick={() => store.takeSeat(index)}>{t('room.sit')}</BevelButton>}
                  {seat?.user_id === me?.id && (
                    <BevelButton size="sm" variant="secondary" onClick={store.leaveSeat}>{t('room.standUp')}</BevelButton>
                  )}
                </li>
              ))}
            </ul>
            {isHost ? (
              <div className="flex flex-wrap gap-2">
                <BevelButton size="lg" disabled={!room.lobby.some(Boolean)} onClick={store.start}>
                  {over ? t('room.rematch') : t('room.start')}
                </BevelButton>
                <BevelButton variant="secondary" onClick={() => setEditing((v) => !v)}>{t('room.edit')}</BevelButton>
                {!confirmClose && <BevelButton variant="danger" onClick={() => setConfirmClose(true)}>{t('room.close')}</BevelButton>}
              </div>
            ) : (
              <p className="text-sm text-ivory-dim">{t('room.waiting')}</p>
            )}
            {isHost && confirmClose && (
              <div role="group" aria-label={t('room.closeConfirm')} className="flex flex-wrap items-center gap-2">
                <span>{t('room.closeConfirm')}</span>
                <BevelButton variant="danger" onClick={store.closeRoom}>{t('room.closeYes')}</BevelButton>
                <BevelButton variant="secondary" onClick={() => setConfirmClose(false)}>{t('common.cancel')}</BevelButton>
              </div>
            )}
            {isHost && editing && (
              <RoomConfigForm initial={room.config} submitLabel={t('common.save')}
                onSubmit={(config) => { store.updateConfig(config); setEditing(false) }} />
            )}
          </Panel>}
        </>
      )}
      {showVictory && over && (
        // without its file the podium below still tells who won
        <ChunkBoundary fallback={null}>
          <Suspense fallback={null}>
            <VictoryScreen result={over.result} me={mySeat} names={names.length === over.result.seats.length ? names : over.result.seats}
              isHost={isHost} kit={room.game === 'poker' || engine21} onRematch={store.start} onClose={() => setDismissed(over.matchId)} />
          </Suspense>
        </ChunkBoundary>
      )}
      {/* One table instance per match, live or finished, so the last round's staging is not cut off. */}
      {store.match && (running || match?.finished) && (
        // A paused table (spec §6, Pausa): its clocks stand still under a veil that says who paused it.
        <div className="relative">
          <FrozenClock.Provider value={paused ? store.pausedAt : null}>
            {store.match.view.game === 'blackjack' && !engine21 && (
              <ChunkBoundary fallback={<TableLoading failed />}>
                <Suspense fallback={<TableLoading />}>
                  <BlackjackTable key={store.match.id} view={store.match.view} names={names} deadlines={store.match.deadlines} rewards
                    onAction={act} toolbar={pauseButton} />
                </Suspense>
              </ChunkBoundary>
            )}
            {store.match.view.game === 'blackjack' && engine21 && tableClosed !== store.match.id && (
              <ChunkBoundary fallback={<TableLoading failed />}>
              <Suspense fallback={<TableLoading />}>
                <BlackjackEngineTable key={store.match.id} view={store.match.view} names={names} deadlines={store.match.deadlines}
                  onAction={act} toolbar={pauseButton} chaos={room.config.events_mode !== 'off'}
                  onRematch={match?.finished && isHost ? store.start : undefined}
                  onLobby={match?.finished ? () => setTableClosed(store.match?.id ?? null) : undefined}
                  pausedAt={paused ? store.pausedAt : null} refused={store.lastError} reconnecting={store.status === 'reconnecting'}
                  veil={veil} />
              </Suspense>
              </ChunkBoundary>
            )}
            {store.match.view.game === 'poker' && tableClosed !== store.match.id && (
              <ChunkBoundary fallback={<TableLoading failed />}>
              <Suspense fallback={<TableLoading />}>
                <PokerTable key={store.match.id} view={store.match.view} names={names} deadlines={store.match.deadlines}
                  onAction={act} toolbar={pauseButton} chaos={room.config.events_mode !== 'off'}
                  onRematch={match?.finished && isHost ? store.start : undefined}
                  onLobby={match?.finished ? () => setTableClosed(store.match?.id ?? null) : undefined}
                  pausedAt={paused ? store.pausedAt : null} refused={store.lastError} reconnecting={store.status === 'reconnecting'}
                  veil={paused && (
                    <PauseVeil key={`${paused.by}-${store.pausedAt}`} name={paused.name} mine={paused.by === me?.id}
                      resumeIn={paused.resume_in} onResume={seated ? store.resume : undefined} />
                  )} />
              </Suspense>
              </ChunkBoundary>
            )}
            {store.match.view.game === 'chess' && tableClosed !== store.match.id && (
              <ChunkBoundary fallback={<TableLoading failed />}>
              <Suspense fallback={<TableLoading />}>
                <ChessTable key={store.match.id} view={store.match.view} names={names} deadlines={store.match.deadlines}
                  botLevel={chessBot(match?.seats, store.match.seat, room.config)} onAction={act} toolbar={pauseButton}
                  pausedAt={paused ? store.pausedAt : null} refused={store.lastError} reconnecting={store.status === 'reconnecting'}
                  veil={paused && (
                    <PauseVeil key={`${paused.by}-${store.pausedAt}`} name={paused.name} mine={paused.by === me?.id}
                      resumeIn={paused.resume_in} onResume={seated ? store.resume : undefined} />
                  )}
                  onRematch={match?.finished && isHost ? store.start : undefined}
                  onLobby={match?.finished ? () => setTableClosed(store.match?.id ?? null) : undefined}
                  analysis={store.extras?.matchId === store.match.id ? store.extras.analysis : null}
                  verified={over?.matchId === store.match.id ? check : null} />
              </Suspense>
              </ChunkBoundary>
            )}
          </FrozenClock.Provider>
          {store.match.view.game === 'blackjack' && !engine21 && veil}
        </div>
      )}
    </div>
  )
}

/** The other seat's AI level when it is a bot (the chess plates name it). */
function chessBot(seats: { kind: 'user' | 'bot' }[] | undefined, mine: number | null, config: RoomState['config']): string | null {
  if (!seats || mine === null || config.game !== 'chess') return null
  return seats[1 - mine]?.kind === 'bot' ? config.ai_level : null
}
