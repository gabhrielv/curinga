import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet, useLocation } from 'react-router'
import { reload } from '../app/reload'
import { BevelButton } from '../design/BevelButton'
import { localStatus } from './status'

/** Around every page of the game with no server: it waits for the game, or says why there is none. */
export function LocalGate() {
  const { t } = useTranslation()
  const { phase, saving, retry } = localStatus()
  const { pathname } = useLocation()
  if (phase === 'elsewhere') return <Stopped name="elsewhere" action={<BevelButton onClick={retry}>{t('local.elsewhere.go')}</BevelButton>} />
  if (phase === 'outdated') return <Stopped name="outdated" action={<BevelButton onClick={reload}>{t('chess.reload')}</BevelButton>} />
  if (phase === 'failed') return <Stopped name="failed" action={<BevelButton onClick={retry}>{t('room.retry')}</BevelButton>} />
  return (
    <>
      {!saving && <NotSaving />}
      {phase === 'loading' && pathname !== '/' ? <LocalLoading /> : <Outlet />}
    </>
  )
}

function Veil({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main id="main" className="fixed inset-0 z-40 grid place-content-center justify-items-center gap-4 bg-room px-6 text-center">
      <h1 className="m-0 max-w-sm font-display text-3xl font-normal text-gold-light">{title}</h1>
      {children}
    </main>
  )
}

function Stopped({ name, action }: { name: 'elsewhere' | 'outdated' | 'failed'; action: ReactNode }) {
  const { t } = useTranslation()
  return (
    <Veil title={t(`local.${name}.title`)}>
      <p role="alert" className="m-0 max-w-xs text-ivory-dim">{t(`local.${name}.text`)}</p>
      {action}
    </Veil>
  )
}

/** The table's own loading, with what is left of the download. */
export function LocalLoading() {
  const { t } = useTranslation()
  const percent = Math.round(localStatus((s) => s.progress) * 100)
  return (
    <Veil title={t('app.name')}>
      <p className="m-0 text-ivory-dim tabular-nums">{percent < 100 ? t('local.loading', { percent }) : t('local.starting')}</p>
      <div role="progressbar" aria-label={t('common.loading')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
        className="h-1.5 w-56 overflow-hidden rounded-full bg-ivory/15">
        <div className="h-full origin-left bg-gold-light transition-transform duration-300" style={{ transform: `scaleX(${percent / 100})` }} />
      </div>
    </Veil>
  )
}

function NotSaving() {
  const { t } = useTranslation()
  const [read, setRead] = useState(false)
  if (read) return null
  return (
    <div role="status" className="fixed inset-x-3 top-[max(env(safe-area-inset-top),0.75rem)] z-50 mx-auto flex max-w-md items-center justify-between gap-2 rounded-lg bg-bordeaux py-1 pr-1 pl-4 text-sm text-ivory shadow-lg">
      <span>{t('local.notSaving')}</span>
      <button type="button" aria-label={t('common.dismiss')} onClick={() => setRead(true)}
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md font-display text-lg hover:bg-black/20"><span aria-hidden>×</span></button>
    </div>
  )
}
