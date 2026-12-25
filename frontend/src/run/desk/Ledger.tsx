import { type ReactNode, type RefObject, useLayoutEffect, useRef } from 'react'
import type { RunView } from '../../net/protocol'
import { dangerOf } from './danger'
import type { Layout } from './geometry'
import { write } from './motion'
import { useWords } from './words'

interface SumProps { text: string; pen: RefObject<HTMLElement | null>; stage: RefObject<HTMLElement | null>; onWritten: () => void }

/** The debt: when it changes the pen strikes the old sum and writes the new one. */
function Debt({ text, pen, stage, onWritten }: SumProps) {
  const node = useRef<HTMLSpanElement>(null)
  const written = useRef(onWritten)
  useLayoutEffect(() => { written.current = onWritten })
  useLayoutEffect(() => {
    const sum = node.current!
    if (!sum.hasChildNodes()) { sum.textContent = text; return }
    void write(sum, text, { pen: pen.current, host: stage.current ?? sum }).then(() => written.current())
  }, [text, pen, stage])
  return <span ref={node} className="desk-debt desk-num" data-testid="debt" aria-live="polite" />
}

interface Props {
  view: RunView
  layout: Layout
  pen: RefObject<HTMLElement | null>
  stage: RefObject<HTMLElement | null>
  /** The pen is free again after writing. */
  onWritten: () => void
  onMenu: () => void
  children: ReactNode
}

/** The open ledger: what I owe, what I have, and the act's map below. */
export function Ledger({ view, layout, pen, stage, onWritten, onMenu, children }: Props) {
  const { t, money, owed } = useWords()
  const fichas = money(view.fichas)
  return (
    <>
      <div className="desk-book" style={{ ...layout.book, '--k': layout.k, ...dangerOf(view.debt, view.limit) } as React.CSSProperties}>
        <div className="desk-leaf" aria-hidden="true" />
        <div className="desk-leaf lit" aria-hidden="true" />
        <div className="desk-page" style={layout.page}>
          <div className="desk-head">
            <p className="desk-who">{t('run.desk.owe', { to: t(`run.creditors.${view.creditor}.to`) })}</p>
            <Debt text={owed(view.debt)} pen={pen} stage={stage} onWritten={onWritten} />
            <p className="desk-limit"><span>{t('run.desk.act', { act: view.act })}</span> · {t('run.desk.limit')} <span className="desk-num">{money(view.limit)}</span></p>
            <p className="desk-fichas" aria-label={t('run.desk.fichasOf', { amount: fichas })}>
              <b className={`desk-num${fichas.length > 6 ? ' long' : ''}`}>{fichas}</b><span>{t('run.desk.fichas')}</span>
            </p>
          </div>
          {children}
        </div>
      </div>
      <button type="button" className="desk-ribbon" style={{ left: layout.ribbon }} aria-label={t('run.desk.menu')} onClick={onMenu}>
        <span aria-hidden="true"><i /><i /><i /></span>
      </button>
    </>
  )
}
