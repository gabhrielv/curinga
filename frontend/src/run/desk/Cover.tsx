import type { ReactNode, RefObject } from 'react'
import { CREDITORS, FIRST_CARD } from '../creditors'
import type { Layout } from './geometry'
import { useWords } from './words'

/** The closed ledger, on the desk. */
export function Cover({ layout, at, children }: { layout: Layout; at: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  return <div className="desk-cover" ref={at} style={{ ...layout.cover, '--k': layout.k } as React.CSSProperties}><div className="desk-inside">{children}</div></div>
}

interface FaceProps { creditor: string; emblem: string; before?: ReactNode; after?: ReactNode; foot?: ReactNode }

/** Whose ledger it is, stamped on the cover: the name, the emblem, the terms of the loan. */
export function CreditorFace({ creditor, emblem, before, after, foot }: FaceProps) {
  const { t, money } = useWords()
  const terms = CREDITORS.find(({ id }) => id === creditor)!
  return (
    <>
      <p>{t('run.start.ask')}</p>
      <h1>{t(`run.creditors.${creditor}.name`)}</h1>
      <div className="desk-pick">{before ?? <span />}<img src={emblem} alt="" />{after ?? <span />}</div>
      <div role="group" aria-label={t('run.start.terms')}>
        <dl>
          <dt>{t('run.start.limit')}</dt><dd className="desk-num">{money(terms.limit)}</dd>
          <dt>{t('run.start.slots')}</dt><dd className="desk-num">{terms.slots ?? t('run.start.endless')}</dd>
          <dt>{t('run.start.first')}</dt><dd className="desk-num">{money((FIRST_CARD * terms.card_percent) / 100)}</dd>
        </dl>
      </div>
      <p>{t(`run.creditors.${creditor}.line`)}</p>
      {foot}
    </>
  )
}
