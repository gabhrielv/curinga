import { useState } from 'react'
import type { EventPaper, RunAction, RunDeal, RunView } from '../../../net/protocol'
import { LeaveFor, Paper } from '../Paper'
import type { Told } from '../scenes'
import { DealTerm, Term } from '../Term'
import { useWords } from '../words'
import { PickDeal } from './PickDeal'

type Choice = EventPaper['choices'][number]
interface Props { view: RunView; paper: EventPaper; onAct: (action: RunAction) => void }

/** Why a choice is closed to me. The server only says that it is. */
function whyNot(view: RunView, paper: EventPaper, { id, fichas, debt }: Choice): string {
  if (view.fichas < -fichas) return 'fichas'
  if (id === 'buy') return paper.benefit ? (view.fichas < (paper.cost ?? 0) ? 'fichas' : 'limit') : 'case'
  if (debt > 0 && view.debt + debt > view.limit) return 'limit'
  if (debt < 0 && view.debt === 0) return 'owe'
  return 'deal'
}

/** An envelope opened: its story, and the ways out of it. Some ask which of my deals they are about. */
export function Event({ view, paper, onAct }: Props) {
  const { t, money } = useWords()
  const [asked, setAsked] = useState<{ index: number; first: RunDeal | null } | null>(null)
  const [then, setThen] = useState<(() => void) | null>(null)
  const ways = (index: number) => view.legal.filter((action) => action.kind === 'choose' && action.index === index)
  const answer = (action: RunAction) => { setAsked(null); setThen(() => () => onAct(action)) }

  const words = `run.events.${paper.event}`
  const choose = (index: number) => {
    if (ways(index).some((action) => action.deal !== undefined)) setAsked({ index, first: null })
    else answer({ kind: 'choose', index })
  }

  const open = asked ? ways(asked.index) : []
  const passing = open.some((action) => action.other !== undefined)
  const among = (uids: (number | undefined)[]) => view.deals.filter((deal) => uids.includes(deal.uid))
  const gives = (deal: RunDeal) => t(`run.benefits.${deal.benefit}.text`)
  const about = (deal: RunDeal) => (passing ? t(`run.styles.${deal.style}.name`) : paper.event === 'fountain' ? t(`run.prices.${deal.price}`) : gives(deal))

  return (
    <>
      <Paper title={t(`${words}.name`)} kind="slip">
        <LeaveFor then={then} />
        <p>{t(`${words}.text`)}</p>
        {paper.boss && <p><b>{t('run.desk.event.next', { name: t(`run.bosses.${paper.boss.id}.name`), rule: t(`run.bosses.${paper.boss.id}.rule`, paper.boss.numbers) })}</b></p>}
        {paper.benefit && <DealTerm benefit={paper.benefit} note={t('run.desk.fichasOf', { amount: money(paper.cost ?? 0) })} />}
        <div className="desk-choices">
          {paper.choices.map((choice, index) => {
            const sums = { fichas: money(Math.abs(choice.fichas)), debt: money(Math.abs(choice.debt)) }
            const closed = ways(index).length === 0
            return (
              <Term key={choice.id} name={t(`${words}.choices.${choice.id}.name`, sums)} state={closed ? 'off' : undefined}
                text={closed ? t(`run.desk.why.${whyNot(view, paper, choice)}`) : t(`${words}.choices.${choice.id}.text`, sums)} onPick={() => choose(index)} />
            )
          })}
        </div>
      </Paper>
      {asked && !asked.first && (
        <PickDeal key="first" title={t(`run.desk.event.${passing ? 'pass' : paper.event === 'fountain' ? 'wash' : 'trade'}`)}
          deals={among(open.map((action) => action.deal))} about={about} onBack={() => setAsked(null)}
          onPick={(deal) => (passing ? setAsked({ ...asked, first: deal }) : answer({ kind: 'choose', index: asked.index, deal: deal.uid }))} />
      )}
      {asked?.first && (
        <PickDeal key="other" title={t('run.desk.event.passTo')} about={gives} onBack={() => setAsked({ ...asked, first: null })}
          deals={among(open.filter((action) => action.deal === asked.first!.uid).map((action) => action.other))}
          onPick={(deal) => answer({ kind: 'choose', index: asked.index, deal: asked.first!.uid, other: deal.uid })} />
      )}
    </>
  )
}

/** What chance decided, on the same slip. */
export function Outcome({ told, onDone }: { told: Told; onDone: () => void }) {
  const { t, money } = useWords()
  return (
    <Paper title={t(`run.events.${told.event}.name`)} kind="slip" yes={{ label: t('run.desk.event.go'), onPress: onDone }}>
      <p>{told.took ? t('run.desk.event.took', { name: t(`run.benefits.${told.took}.name`) })
        : t(told.won ? 'run.desk.event.won' : 'run.desk.event.lost', { amount: money(told.won) })}</p>
    </Paper>
  )
}
