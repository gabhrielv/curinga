import { useMutation } from '@tanstack/react-query'
import { type CSSProperties, useId, useState } from 'react'
import { Trans } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { BevelButton } from '../design/BevelButton'
import { cx } from '../design/cx'
import { LOCAL } from '../local/flag'
import { api, unwrap } from '../net/api'
import { errorText } from '../net/errors'
import type { components } from '../net/schema'
import { ledgerOf } from '../run/art'
import { useWords } from '../run/desk/words'
import './run-card.css'

type Going = components['schemas']['RunOut']
/** The map's floors; one more is the boss. */
const FLOORS = 8

/** The solo run on the hub: a corner of the creditor's desk, with their closed ledger across its edge
 * (DESIGN.md §13). `run` is the one going on; undefined while the server has not said. */
export function RunCard({ run }: { run: Going | null | undefined }) {
  const { t, money, owed, level } = useWords()
  const navigate = useNavigate()
  const id = useId()
  const [asking, setAsking] = useState(false)
  const abandon = useMutation({
    mutationFn: () => unwrap(api.POST('/api/runs/current/abandon')),
    onSuccess: () => navigate('/run'),
  })
  const creditor = run?.creditor ?? 'casa'
  const { desk, cover, emblem } = ledgerOf(creditor)
  const go = 'run-card-go inline-flex min-h-12 items-center justify-center rounded-full border border-gold-light font-body font-bold tracking-wide text-room'
  return (
    <section aria-labelledby={id} className="run-card" style={{ '--desk': `url(${desk})` } as CSSProperties}>
      <div>
        <h2 id={id} className="font-display text-xl tracking-wide">{t('hub.run')}</h2>
        {run ? (
          <>
            <p><Trans i18nKey="hub.owe" values={{ debt: owed(run.debt), to: t(`run.creditors.${creditor}.to`), limit: money(run.limit) }} components={{ b: <b /> }} /></p>
            <p>
              {t(run.floor > FLOORS - 1 ? 'hub.whereBoss' : 'hub.where', { act: run.act, floor: Math.max(1, run.floor) })}
              {(run.ascension > 0 || run.infinite > 0) && ` ${level(run.ascension, run.infinite)}.`}
            </p>
          </>
        ) : <p>{t('hub.runText')}</p>}
      </div>
      <span aria-hidden className="run-card-book" style={{ backgroundImage: `url(${cover})` }}><img src={emblem} alt="" /></span>
      <Link to="/run" className={cx(go, run === undefined && !LOCAL && 'invisible')}>{t(run ? 'hub.goOn' : run === undefined ? 'local.play' : 'hub.newRun')}</Link>
      {run && !asking && <button type="button" className="run-card-quit" onClick={() => setAsking(true)}>{t('hub.another')}</button>}
      {run && asking && (
        <div role="group" aria-label={t('hub.sure')} className="run-card-ask">
          <p>{t('hub.sure')} {t('hub.sureText')}</p>
          <BevelButton size="sm" variant="danger" disabled={abandon.isPending} onClick={() => abandon.mutate()}>{t('hub.yes')}</BevelButton>
          <BevelButton size="sm" variant="secondary" onClick={() => { abandon.reset(); setAsking(false) }}>{t('common.back')}</BevelButton>
          {abandon.error && <p role="alert">{errorText(t, abandon.error)}</p>}
        </div>
      )}
    </section>
  )
}
