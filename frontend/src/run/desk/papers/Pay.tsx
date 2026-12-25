import { useState } from 'react'
import type { RunAction, RunView } from '../../../net/protocol'
import { chips, ring } from '../sounds'
import { useWords } from '../words'

const STEP = 1000

interface Props { view: RunView; onAct: (action: RunAction) => void }

/** "Pagar a dívida": by the thousand, from the most I can. */
export function Pay({ view, onAct }: Props) {
  const { t } = useWords()
  return (
    <section>
      <h3>{t('run.desk.pay.title')}</h3>
      {view.debt === 0 ? <p>{t('run.desk.why.owe')}</p>
        : view.pay_max === 0 ? <p>{t('run.desk.why.fichas')}</p>
          : <Stepper key={`${view.debt} ${view.pay_max}`} debt={view.debt} most={view.pay_max} onPay={(amount) => onAct({ kind: 'pay', amount })} />}
    </section>
  )
}

function Stepper({ debt, most, onPay }: { debt: number; most: number; onPay: (amount: number) => void }) {
  const { t, money } = useWords()
  const [amount, setAmount] = useState(most)
  const said = money(Math.min(amount, debt))
  const move = (by: number) => { ring('click'); setAmount(amount + by) }
  return (
    <div className="desk-pay">
      <button type="button" aria-label={t('run.desk.pay.less')} disabled={amount <= 0} onClick={() => move(-STEP)}>−</button>
      <output className="desk-num">{said}</output>
      <button type="button" aria-label={t('run.desk.pay.more')} disabled={amount >= most} onClick={() => move(STEP)}>+</button>
      <button type="button" className="desk-plate" aria-label={t('run.desk.pay.amount', { amount: said })} disabled={amount <= 0}
        onClick={() => { chips(); onPay(amount) }}>{t('run.desk.pay.pay')}</button>
    </div>
  )
}
