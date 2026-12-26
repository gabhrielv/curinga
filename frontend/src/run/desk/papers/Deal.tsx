import type { RunDeal, RunView } from '../../../net/protocol'
import { sealOf } from '../../art'
import { Paper } from '../Paper'
import { ink } from '../sounds'
import { useWords } from '../words'

interface Props { deal: RunDeal; view: RunView; onBreak: () => void; onBack: () => void }

/** One of my deals, from its seal: what it gives, what it asks, how it came. It may be thrown away. */
export function Deal({ deal, view, onBreak, onBack }: Props) {
  const { t, money } = useWords()
  const can = view.legal.some((action) => action.kind === 'break' && action.deal === deal.uid)
  const label = deal.break_cost ? t('run.desk.deal.breakFor', { amount: money(deal.break_cost) }) : t('run.desk.deal.break')
  return (
    <Paper title={t(`run.benefits.${deal.benefit}.name`)} kind="slip" low onBack={onBack} backLabel={t('run.desk.deal.keep')}
      yes={{ label, bad: true, disabled: !can, onPress: () => { ink('tear'); onBreak() } }}>
      <img className="desk-its-seal" src={sealOf(deal)} alt="" />
      {deal.off && <p className="desk-red">{t('run.desk.deals.off')}</p>}
      <h3>{t('run.desk.contract.win')}</h3>
      <p>{t(`run.benefits.${deal.benefit}.text`)}</p>
      <h3>{t('run.desk.contract.for')}</h3>
      <p>{deal.price ? t(`run.prices.${deal.price}`) : t('run.desk.deal.nothing')}</p>
      {deal.style && (
        <>
          <h3>{t(`run.styles.${deal.style}.name`)}</h3>
          <p>{t(`run.styles.${deal.style}.text`)}{deal.style === 'aside' && deal.bought && <> {t('run.desk.rest.aside')}</>}</p>
        </>
      )}
      <p className="desk-soft">{can ? t('run.desk.deal.sure') : t(`run.desk.why.${view.fichas < deal.break_cost ? 'fichas' : 'limit'}`)}</p>
    </Paper>
  )
}
