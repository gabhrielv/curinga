import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import { BevelButton } from '../design/BevelButton'
import { Panel } from '../design/Panel'
import { BlackjackTable } from '../games/blackjack/BlackjackTable'
import { RoundOutcome } from '../games/blackjack/RoundOutcome'
import { isMatchId } from '../games/blackjack/links'
import { seatNames } from '../games/names'
import { HandOutcome } from '../games/poker/HandOutcome'
import { PokerTable } from '../games/poker/PokerTable'
import { api, unwrap } from '../net/api'
import { errorText } from '../net/errors'
import type { MatchView } from '../net/protocol'
import { verifyCommit } from '../net/verify'

interface Replay {
  match_id: string
  seats: string[]
  /** Poker bots' personalities, translated like at the table (null for people and 21 bots). */
  bot_styles?: (string | null)[]
  seed: string
  commit: string
  frames: { seq: number; actor: string | null; action: Record<string, unknown> | null; view: MatchView }[]
}

const STEP_MS = 700

export function ReplayPage() {
  const { id = '' } = useParams()
  return isMatchId(id) ? <Replay id={id} /> : <ReplayNotFound />
}

function ReplayNotFound() {
  const { t } = useTranslation()
  return (
    <Panel className="mx-auto mt-6 flex max-w-sm flex-col gap-3">
      <h1 className="font-display text-2xl tracking-wide">{t('replay.notFound')}</h1>
      <p className="text-ivory-dim">{t('replay.notFoundBody')}</p>
      <Link to="/" className="inline-flex min-h-11 items-center font-display tracking-wide underline underline-offset-4">
        {t('notFound.back')}
      </Link>
    </Panel>
  )
}

function Replay({ id }: { id: string }) {
  const { t } = useTranslation()
  const replay = useQuery({
    queryKey: ['replay', id],
    queryFn: async () =>
      (await unwrap(api.GET('/api/replays/{match_id}', { params: { path: { match_id: id } } }))) as unknown as Replay,
  })
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [verified, setVerified] = useState<boolean | null>(null)
  const frames = replay.data?.frames ?? []

  // The browser recomputes SHA-256(seed || match id) itself: it does not take the server's word.
  useEffect(() => {
    if (replay.data) void verifyCommit(replay.data.seed, replay.data.match_id, replay.data.commit).then(setVerified)
  }, [replay.data])

  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => setStep((s) => (s + 1 < frames.length ? s + 1 : s)), STEP_MS)
    return () => clearInterval(timer)
  }, [playing, frames.length])

  if (replay.error) return <Panel role="alert" className="mx-auto mt-6 max-w-sm">{errorText(t, replay.error)}</Panel>
  if (!replay.data || frames.length === 0) return <p className="font-display tracking-wide">{t('common.loading')}</p>
  const frame = frames[Math.min(step, frames.length - 1)]!
  const styles = replay.data.bot_styles ?? []
  const names = seatNames(replay.data.seats.map((name, i) => ({
    kind: styles[i] ? 'bot' : 'user', name, user_id: null, connected: true, bot_controlled: false, bot_style: styles[i] ?? null,
  })), t)
  const position = t('replay.step', { step: step + 1, total: frames.length })

  return (
    <div className="flex flex-col gap-3">
      <h1 className="font-display text-[clamp(2rem,6vw,2.75rem)] tracking-wide">{t('replay.title')}</h1>
      <p role="status" className={verified ? 'text-gold-light' : verified === false ? 'text-danger' : 'text-ivory-dim'}>
        {verified === null ? '…' : verified ? `✓ ${t('replay.verified')}` : `✗ ${t('replay.notVerified')}`}
      </p>
      <details className="text-xs text-ivory-dim">
        <summary className="min-h-11 cursor-pointer content-center">{t('replay.seed')} / {t('replay.commit')}</summary>
        <code translate="no" className="break-all">{replay.data.seed}</code>
        <br />
        <code translate="no" className="break-all">{replay.data.commit}</code>
      </details>
      <div className="flex flex-wrap items-center gap-2">
        <BevelButton size="sm" variant="secondary" onClick={() => setStep((s) => Math.max(0, s - 1))}>{t('replay.prev')}</BevelButton>
        <BevelButton size="sm" onClick={() => setPlaying((p) => !p)}>{playing ? t('replay.pause') : t('replay.play')}</BevelButton>
        <BevelButton size="sm" variant="secondary" onClick={() => setStep((s) => Math.min(frames.length - 1, s + 1))}>
          {t('replay.next')}
        </BevelButton>
        <input aria-label={position} type="range" min={0} max={frames.length - 1} value={step}
          onChange={(e) => setStep(Number(e.target.value))} className="min-w-32 flex-1 accent-gold" />
        <span className="font-display text-sm tabular-nums">{position}</span>
      </div>
      {frame.view.game === 'blackjack' ? (
        <>
          {frame.view.last_round?.dealer && <RoundOutcome last={frame.view.last_round} names={names} />}
          <BlackjackTable view={frame.view} names={names} />
        </>
      ) : (
        <>
          {frame.view.last_hand && <HandOutcome last={frame.view.last_hand} names={names} />}
          <PokerTable view={frame.view} names={names} />
        </>
      )}
    </div>
  )
}
