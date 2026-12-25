/** The ledger's own pause, on its ribbon: what I have, the rules, the options, leaving and giving up. */

import { useState } from 'react'
import { useMe, useUpdateMe } from '../../app/session'
import type { RunView } from '../../net/protocol'
import { sealOf } from '../art'
import { useLeave } from './leaving'
import { Paper, Scroll } from './Paper'
import { drawnIn, isAscension, lower, useWords } from './words'

type Page = 'deals' | 'rules' | 'options' | 'abandon'
interface Props { view: RunView; onClose: () => void; onLeave?: () => void; onAbandon?: () => void }

export function RunPause({ view, onClose, onLeave, onAbandon }: Props) {
  const { t, level } = useWords()
  const [page, setPage] = useState<Page | null>(null)
  const close = () => setPage(null)
  const floor = view.path.length
  return (
    <>
      <Paper title={t('run.desk.pause.title')} kind="slip" onBack={onClose} backLabel={t('run.desk.pause.go')}>
        <p className="desk-soft">{t(floor ? 'run.desk.pause.where' : 'run.desk.pause.whereStart', { act: view.act, floor })}</p>
        <div className="desk-index">
          <Line name={t('run.desk.pause.deals')} onClick={() => setPage('deals')}
            value={view.slots === null ? String(view.used) : t('run.desk.pause.used', { used: view.used, slots: view.slots })} />
          <Line name={t('run.desk.pause.rules')} value={view.ascension ? level(view.ascension, view.infinite) : ''} onClick={() => setPage('rules')} />
          <Line name={t('run.desk.pause.options')} onClick={() => setPage('options')} />
          {onLeave && <Leaver name={t('run.desk.pause.leave')} onLeave={onLeave} />}
          {onAbandon && <Line name={t('run.desk.pause.abandon')} bad onClick={() => setPage('abandon')} />}
        </div>
      </Paper>
      {page === 'deals' && <MyDeals view={view} onBack={close} />}
      {page === 'rules' && <Rules view={view} onBack={close} />}
      {page === 'options' && <Options onBack={close} />}
      {page === 'abandon' && (
        <Paper title={t('run.desk.pause.sure')} kind="slip" over onBack={close}
          yes={{ label: t('run.desk.pause.yes'), onPress: () => onAbandon?.(), bad: true }}>
          <p>{t('run.desk.pause.sureText', { creditor: lower(t(`run.creditors.${view.creditor}.name`)) })}</p>
        </Paper>
      )}
    </>
  )
}

/** A line that opens something. */
export function Line({ name, value = '', bad = false, onClick }: { name: string; value?: string; bad?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`desk-line${bad ? ' bad' : ''}`} onClick={onClick}>
      <b>{name}</b> <span>{value}</span>
      <svg className="desk-chevron" viewBox="0 0 10 17" aria-hidden="true"><path d="M2 2l6 6.5L2 15" /></svg>
    </button>
  )
}

/** The line that takes me out of here, once its paper is off. */
export function Leaver({ name, onLeave }: { name: string; onLeave: () => void }) {
  const leave = useLeave()
  return <Line name={name} onClick={() => leave(onLeave)} />
}

/** Every deal of mine written out: what it gives, what it asks, how it came. */
export function MyDeals({ view, onBack }: { view: RunView; onBack: () => void }) {
  const { t } = useWords()
  return (
    <Paper title={t('run.desk.pause.deals')} over onBack={onBack}>
      <p className="desk-soft">{t('run.desk.deals.text')}</p>
      {view.deals.length === 0 ? <p>{t('run.desk.deals.none')}</p> : (
        <Scroll>
          <ul className="desk-list">
            {view.deals.map((deal) => (
              <li key={deal.uid} data-off={deal.off || undefined}>
                <img src={sealOf(deal)} alt="" />
                <div>
                  <b>{t(`run.benefits.${deal.benefit}.name`)}</b>
                  <p>{t(`run.benefits.${deal.benefit}.text`)}</p>
                  {deal.price && <p className="desk-soft">{t('run.desk.deals.price', { price: lower(t(`run.prices.${deal.price}`)) })}</p>}
                  {deal.style && <p className="desk-red">{t('run.desk.deals.style', { name: t(`run.styles.${deal.style}.name`), text: lower(t(`run.styles.${deal.style}.text`)) })}</p>}
                  {deal.off && <p className="desk-red">{t('run.desk.deals.off')}</p>}
                </div>
              </li>
            ))}
          </ul>
        </Scroll>
      )}
    </Paper>
  )
}

function Rules({ view, onBack }: { view: RunView; onBack: () => void }) {
  const { t, change } = useWords()
  const drawn = drawnIn(view), ascension = view.changes.filter(isAscension)
  return (
    <Paper title={t('run.desk.pause.rules')} over onBack={onBack}>
      <Scroll>
        <h3>{t('run.desk.rules.creditor')}</h3>
        <p>{t(`run.creditors.${view.creditor}.name`)}. {t(`run.creditors.${view.creditor}.line`)}</p>
        {view.waiting.length > 0 && <><h3>{t('run.desk.rules.waiting')}</h3>{view.waiting.map((id, i) => <p key={i}>{t(`run.waiting.${id}`)}</p>)}</>}
        <h3>{t('run.desk.rules.against')}</h3>
        {view.changes.length === 0 ? <p>{t('run.desk.rules.none')}</p> : (
          <ol className="desk-rules">
            {ascension.map((id) => <li key={id}><span className="desk-num">{id.slice(1)}</span>{change(id)}</li>)}
            {drawn.map((id) => <li key={id} className="desk-red"><span className="desk-num">∞</span>{change(id)}</li>)}
          </ol>
        )}
      </Scroll>
    </Paper>
  )
}

/** Sound and motion, the account's own settings: they hold everywhere, not only here. */
export function Options({ onBack }: { onBack: () => void }) {
  const { t } = useWords()
  const { data: me } = useMe()
  const save = useUpdateMe()
  const settings = (me?.settings ?? {}) as { volume?: number; reduced_motion?: boolean }
  const loud = (settings.volume ?? 0.6) > 0, still = settings.reduced_motion ?? false
  return (
    <Paper title={t('run.desk.pause.options')} kind="slip" over onBack={onBack}>
      <div className="desk-index">
        <Line name={t('run.desk.options.sound')} value={t(`run.desk.options.${loud ? 'on' : 'off'}`)}
          onClick={() => save.mutate({ settings: { volume: loud ? 0 : 0.6 } })} />
        <Line name={t('run.desk.options.motion')} value={t(`run.desk.options.${still ? 'reduced' : 'full'}`)}
          onClick={() => save.mutate({ settings: { reduced_motion: !still } })} />
      </div>
    </Paper>
  )
}
