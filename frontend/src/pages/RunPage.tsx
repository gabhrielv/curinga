import { useMutation, useQuery } from '@tanstack/react-query'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { useMe } from '../app/session'
import { BevelButton } from '../design/BevelButton'
import { Panel } from '../design/Panel'
import { api, unwrap } from '../net/api'
import { ApiError, type ErrorInfo } from '../net/errors'
import type { RunSnapshot, RunView } from '../net/protocol'
import { verifyCommit } from '../net/verify'
import { AccountOffer } from '../run/AccountOffer'
import { Desk } from '../run/desk/Desk'
import type { Proof } from '../run/desk/papers/Endings'
import { Start, type Terms } from '../run/desk/Start'
import type { components } from '../net/schema'
import { useRunStore } from '../stores/run'
import { RunTable } from './RunTable'
import { preload, useEngine } from './runTables'

type Creditor = components['schemas']['RunIn']['creditor']
const infoOf = (error: unknown): ErrorInfo | null =>
  error ? (error instanceof ApiError ? { code: error.code, message: error.message } : { code: 'NETWORK', message: '' }) : null
const NOTHING_WON = { ascension: 0, infinite: 0 }

/** The solo run (spec F4 §13): the creditor's desk, the tables of its fights, and the start of another. */
export function RunPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { data: me } = useMe()
  const { run, none, over, status, closeCode, lastError, clearError } = useRunStore()
  /** The run whose closed ledger I left for another. */
  const [left, setLeft] = useState<RunView & { id: string } | null>(null)
  /** Begun here, by a guest who was not asked yet whether to keep it. */
  const [unkept, setUnkept] = useState<string | null>(null)
  const connect = () => useRunStore.getState().connect()

  useEffect(() => {
    useRunStore.getState().connect()
    return () => useRunStore.getState().disconnect()
  }, [])

  const begin = useMutation({
    mutationFn: ({ creditor, ...terms }: Terms) => unwrap(api.POST('/api/runs', { body: { creditor: creditor as Creditor, ...terms } })),
    onSuccess: ({ id }) => { if (me?.is_guest) setUnkept(id); connect() },
    // begun somewhere else meanwhile: that one, then
    onError: (error) => { if (error instanceof ApiError && error.code === 'RUN_ACTIVE') connect() },
  })
  const abandon = useMutation({ mutationFn: () => unwrap(api.POST('/api/runs/current/abandon')) })
  // what winning has opened changes only when a run ends
  const progress = useQuery({
    queryKey: ['runs', 'progress', run?.id ?? null],
    queryFn: () => unwrap(api.GET('/api/runs/progress')),
    enabled: none || over !== null || left !== null,
    gcTime: 0,
  })
  const open = progress.data ?? (progress.isError ? NOTHING_WON : null)
  const proof = useProof(run, over?.seed)

  if (closeCode === 4401) {
    return (
      <Room>
        <p>{t('errors.UNAUTHENTICATED')}</p>
        <Link to={`/entrar?next=${encodeURIComponent('/run')}`} className="inline-flex min-h-11 items-center font-display underline underline-offset-4">{t('auth.login')}</Link>
      </Room>
    )
  }
  if (status === 'unreachable') {
    return (
      <Room>
        <p role="alert">{t('room.unreachable')}</p>
        <BevelButton onClick={connect}>{t('room.retry')}</BevelButton>
      </Room>
    )
  }

  // one that ended while the line was down is not on the desk any more: the server has none
  const mine = run && !(none && run.view.phase !== 'over') && (run.id !== left?.id || !open) ? run : null
  const refused = infoOf(begin.error)
  const beginning = !mine && open && (none || left !== null || begin.status !== 'idle')
  const home = () => void navigate('/')
  return (
    <main id="main" className="relative h-dvh overflow-clip bg-[#140507]">
      {mine ? (
        <Playing key={mine.id} run={mine} opening={mine.id === begin.data?.id} proof={proof} abandoning={abandon.isPending}
          offer={mine.id === unkept && <AccountOffer onDone={() => setUnkept(null)} />}
          onHome={home} onAbandon={() => abandon.mutate()} onAgain={() => { begin.reset(); setLeft({ ...mine.view, id: mine.id }) }}
          error={lastError ?? infoOf(abandon.error)} onRead={() => { clearError(); abandon.reset() }} />
      ) : beginning ? (
        <>
          <Start open={open} first={left?.creditor} busy={begin.isPending || begin.isSuccess} onBegin={(terms) => begin.mutate(terms)} onLeave={home} />
          {refused && refused.code !== 'RUN_ACTIVE' && <Refusal error={refused} onRead={() => begin.reset()} />}
        </>
      ) : <p role="status" className="grid h-full place-content-center font-display tracking-wide text-leather-text">{t('common.loading')}</p>}
      {status === 'reconnecting' && (
        <p role="status" className="pointer-events-none fixed inset-x-0 top-2 z-50 mx-auto w-fit rounded-full bg-room/90 px-4 py-1 text-sm text-ivory">{t('room.reconnecting')}</p>
      )}
    </main>
  )
}

/** The seed told at the end, checked in this browser against what the run was promised with. */
function useProof(run: RunSnapshot | null, seed: string | undefined): Proof | undefined {
  const [checked, setChecked] = useState<{ seed: string; ok: boolean } | null>(null)
  const id = run?.id, commit = run?.commit
  useEffect(() => {
    if (!seed || !id || !commit) return
    let here = true
    void verifyCommit(seed, id, commit).then((ok) => { if (here) setChecked({ seed, ok }) }, () => {})
    return () => { here = false }
  }, [seed, id, commit])
  return seed ? { seed, ok: checked?.seed === seed ? checked.ok : null } : undefined
}

function Room({ children }: { children: ReactNode }) {
  return <main id="main" className="grid min-h-dvh place-content-center bg-room p-6"><Panel className="flex max-w-sm flex-col gap-3">{children}</Panel></main>
}

/** What the server said no to, over everything, until it is put away. */
function Refusal({ error, onRead }: { error: ErrorInfo; onRead: () => void }) {
  const { t } = useTranslation()
  return (
    <div role="alert" className="fixed inset-x-3 top-3 z-50 mx-auto flex max-w-md items-center justify-between gap-2 rounded-lg bg-bordeaux py-1 pr-1 pl-4 text-ivory shadow-lg">
      <span>{t(`errors.${error.code}`, { defaultValue: error.message })}</span>
      <button type="button" aria-label={t('common.dismiss')} onClick={onRead}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md font-display text-lg hover:bg-black/20"><span aria-hidden>×</span></button>
    </div>
  )
}

interface PlayingProps {
  run: RunSnapshot
  opening: boolean
  proof: Proof | undefined
  abandoning: boolean
  offer: ReactNode
  error: ErrorInfo | null
  onRead: () => void
  onHome: () => void
  onAbandon: () => void
  onAgain: () => void
}

/** One run, between its desk and its tables. The desk stays as it was under a table, and tells what
 * came of the fight once I am back at it. */
function Playing({ run, opening, proof, abandoning, offer, error, onRead, onHome, onAbandon, onAgain }: PlayingProps) {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const { fight, waiting, extras, status, act, play, leaveFight, sitDown } = useRunStore()
  const { view } = run
  // back in the middle of a fight there is nothing to tell first
  const [desk, setDesk] = useState<{ shown: RunView; from?: RunView; told: RunView | null }>(
    () => ({ shown: view, told: view.phase === 'fight' ? view : null }))
  const seated = fight !== null && desk.shown.phase === 'fight' && desk.told === desk.shown
  const [sat, setSat] = useState(seated)
  if (sat !== seated) setSat(seated)
  if (!seated && desk.shown !== view) setDesk({ shown: view, from: sat ? desk.shown : undefined, told: null })

  const onTold = useCallback((told: RunView) => {
    setDesk((was) => (was.shown === told ? { ...was, told } : was))
    if (told.phase === 'fight') sitDown()
  }, [sitDown])
  const game = view.phase === 'fight' ? view.map.find(({ id }) => id === view.path.at(-1))?.game : undefined
  const engine = useEngine(fight?.view.game)
  useEffect(() => { if (game) preload(game) }, [game])

  return (
    <>
      <div className="h-full" inert={seated} style={seated ? { visibility: 'hidden' } : undefined}>
        <Desk view={desk.shown} from={desk.from} onTold={onTold} onAct={act} busy={waiting || abandoning} opening={opening} offer={offer} proof={proof}
          onLeave={onHome} onAbandon={onAbandon} onAgain={onAgain} />
      </div>
      {seated && (
        <RunTable key={fight.id} fight={fight} run={desk.shown} me={me?.is_guest ? t('common.guest') : me?.username ?? ''} extras={extras} refused={error}
          reconnecting={status === 'reconnecting'} onAction={play} onLeave={onHome} onAccount={leaveFight} />
      )}
      {/* an engine table says itself what it was refused */}
      {error && !(seated && engine) && <Refusal error={error} onRead={onRead} />}
    </>
  )
}
