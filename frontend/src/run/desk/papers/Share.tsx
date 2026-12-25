import type { RunAction, RunDeal, RunView } from '../../../net/protocol'
import { useLeave } from '../leaving'
import { Paper } from '../Paper'
import { useWords } from '../words'
import { Emblem } from './Emblem'

interface Props { view: RunView; fichas: number; onAct: (action: RunAction) => void }

const asksSomething = (deal: RunDeal) => Boolean(deal.price) || (deal.style === 'aside' && deal.bought)

/** "A sua parte": what beating a boss gives. */
export function Share({ view, fichas, onAct }: Props) {
  const { t, money } = useWords()
  const asking = view.deals.filter(asksSomething).length
  const can = (index: number) => view.legal.some((action) => action.kind === 'share' && action.index === index)
  return (
    <Paper title={t('run.desk.share.title')} kind="folder">
      <Emblem game={view.boss.game} />
      <p>{t('run.desk.share.text', { boss: t(`run.bosses.${view.boss.id}.name`) })}</p>
      <Part name={t('run.desk.fichasOf', { amount: money(fichas) })} text={t('run.desk.share.fichasText')} can={can(0)} onPick={() => onAct({ kind: 'share', index: 0 })} />
      <Part name={t('run.desk.share.clean')} text={asking ? t('run.desk.share.cleanText', { count: asking }) : t('run.desk.share.cleanNone')} can={can(1)}
        onPick={() => onAct({ kind: 'share', index: 1 })} />
    </Paper>
  )
}

function Part({ name, text, can, onPick }: { name: string; text: string; can: boolean; onPick: () => void }) {
  const leave = useLeave()
  return <button type="button" className="desk-plate part" disabled={!can} onClick={() => leave(onPick)}>{name} <small>{text}</small></button>
}
