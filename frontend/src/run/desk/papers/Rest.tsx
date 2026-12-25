import { useState } from 'react'
import type { RestPaper, RunAction, RunDeal, RunView } from '../../../net/protocol'
import { useLeave } from '../leaving'
import { Paper, Scroll } from '../Paper'
import { ring } from '../sounds'
import { Term } from '../Term'
import { useWords } from '../words'
import { Pay } from './Pay'
import { PickDeal } from './PickDeal'

interface Props { view: RunView; paper: RestPaper; onAct: (action: RunAction) => void; onLeave: () => void }

/** One thing only: the debt lower, or a style for one of my deals. Paying is not resting. */
export function Rest({ view, paper, onAct, onLeave }: Props) {
  const { t, money, all } = useWords()
  // choosing a style steps from the paper to a deal, and from the deal to its styles
  const [step, setStep] = useState<'rest' | 'deal' | RunDeal>('rest')
  const plain = view.deals.filter((deal) => !deal.style)
  const styles = paper.styles.map(({ style }) => t(`run.styles.${style}.name`))
  const noStyle = paper.styles.length === 0 ? 'rest.noStyles' : plain.length === 0 ? 'rest.styleNone'
    : view.legal.some((action) => action.kind === 'style') ? null : 'why.fichas'
  const out = { label: t('run.desk.rest.go'), onPress: onLeave }
  return (
    <>
      <Paper title={t('run.desk.rest.title')} {...(paper.used ? { yes: out } : { no: out })}>
        <Scroll>
          <p>{t(paper.used ? 'run.desk.rest.used' : 'run.desk.rest.text')}</p>
          {!paper.used && (
            <>
              <Term figure="moon" rarity="rare" name={t('run.desk.rest.sleep')} state={view.debt ? undefined : 'off'}
                text={view.debt ? t('run.desk.rest.sleepText', { amount: money(paper.soothe) }) : t('run.desk.why.owe')}
                onPick={() => { ring('cool'); onAct({ kind: 'soothe' }) }} />
              <Term figure="key" rarity="legendary" name={t('run.desk.rest.style')} state={noStyle ? 'off' : undefined}
                text={noStyle ? t(`run.desk.${noStyle}`) : t('run.desk.rest.styleText', { styles: all(styles) })} onPick={() => setStep('deal')} />
            </>
          )}
          <Pay view={view} onAct={onAct} />
        </Scroll>
      </Paper>
      {step === 'deal' && (
        <PickDeal key="deal" title={t('run.desk.rest.which')} deals={plain} about={(deal) => t(`run.benefits.${deal.benefit}.text`)} onBack={() => setStep('rest')} onPick={setStep} />
      )}
      {typeof step === 'object' && (
        <Styles key="styles" deal={step} view={view} styles={paper.styles} onBack={() => setStep('deal')}
          onPick={(style) => { setStep('rest'); ring('chord'); onAct({ kind: 'style', deal: step.uid, style }) }} />
      )}
    </>
  )
}

interface StylesProps { deal: RunDeal; view: RunView; styles: RestPaper['styles']; onPick: (style: string) => void; onBack: () => void }

function Styles({ deal, view, styles, onPick, onBack }: StylesProps) {
  const { t, money } = useWords()
  return (
    <Paper title={t(`run.benefits.${deal.benefit}.name`)} over onBack={onBack}>
      <p className="desk-soft">{t('run.desk.shop.have', { amount: money(view.fichas) })}</p>
      {styles.map(({ style, cost }) => (
        <Style key={style} style={style} cost={cost} can={view.legal.some((action) => action.kind === 'style' && action.deal === deal.uid && action.style === style)} onPick={onPick} />
      ))}
    </Paper>
  )
}

function Style({ style, cost, can, onPick }: { style: string; cost: number; can: boolean; onPick: (style: string) => void }) {
  const { t, money } = useWords()
  const leave = useLeave()
  const name = t(`run.styles.${style}.name`)
  return (
    <div className="desk-term buy style">
      <span><b>{name}</b> <span>{t(`run.styles.${style}.text`)}{style === 'aside' && <> {t('run.desk.rest.aside')}</>}</span></span>
      <button type="button" className="desk-plate" aria-label={t('run.desk.rest.buy', { name, amount: money(cost) })} disabled={!can}
        onClick={() => leave(() => onPick(style))}>{money(cost)}</button>
    </div>
  )
}
