import { useLayoutEffect, useRef, useState } from 'react'
import type { RunView, Settled, SettledLine } from '../../../net/protocol'
import { dangerOf } from '../danger'
import { countTo, deskTimeline, shake, staged } from '../motion'
import { Paper } from '../Paper'
import { ink, ring } from '../sounds'
import { isAscension, useWords } from '../words'

const RULER = 10

interface Props {
  view: RunView
  /** From before the fight: a deal lost with it still has a name there. */
  before: RunView
  onDone: () => void
}

/** Whether a line is written out: the ruler shows its own marks, and the plaque what the house pays. */
const written = ({ kind, amount, fichas }: SettledLine) => kind !== 'step' && (amount !== 0 || kind === 'saved' || (fichas !== 0 && kind !== 'house'))

/** The account of a fight, line by line as the server wrote it. What it ends on is the server's debt,
 * however much of the telling was seen. */
export function Settlement({ view, before, onDone }: Props) {
  const { t, money, owed } = useWords()
  const [settled] = useState(() => view.settled as Settled)
  const [told, setTold] = useState(0)
  const [owing, setOwing] = useState(settled.debt)
  const [over, setOver] = useState(false)
  const sum = useRef<HTMLElement>(null)
  const plaque = useRef<HTMLParagraphElement>(null)

  useLayoutEffect(() => {
    const put = (debt: number) => { sum.current!.textContent = owed(debt) }
    const stage = sum.current!.closest<HTMLElement>('.desk-stage')!
    put(settled.debt)
    return staged(async (on) => {
      await on.wait(0.55)
      let debt = settled.debt
      for (const [i, line] of settled.lines.entries()) {
        const was = debt
        debt += line.amount
        setTold(i + 1)
        setOwing(debt)
        if (line.kind === 'step') {
          put(debt)
          await on.wait(0.07)
          ink('mark', line.step ?? 1)
          await on.wait(0.07)
        } else if (line.amount > 0) {
          ink('slam', 0.7)
          shake(stage, 8)
          await on.play(countTo(was, debt, 0.7, put))
        } else if (line.amount < 0) {
          if (line.kind === 'saved') ring('chord')
          else ink('mark', RULER + 1)
          await on.play(countTo(was, debt, 0.3, put))
        }
      }
      put(settled.after)
      setOwing(settled.after)
      if (plaque.current) {
        await on.wait(0.15)
        await on.play(deskTimeline()
          .fromTo(plaque.current, { x: 70, y: -170, rotation: 24, opacity: 1 }, { x: 0, y: 0, rotation: 0, duration: 0.36, ease: 'power2.in' })
          .call(() => { ink('plaque'); shake(stage, 5) }))
      }
      setOver(true)
    })
  }, [settled, owed])

  const heard = settled.lines.slice(0, told)
  const marks = Math.min(RULER, settled.steps + heard.filter((line) => line.kind === 'step').length)
  const saved = heard.find((line) => line.kind === 'saved')
  const again = view.phase === 'fight'
  const nameOf = (line: SettledLine) => {
    if (line.kind === 'deal') return t(`run.benefits.${[...before.deals, ...view.deals].find(({ uid }) => uid === line.deal)?.benefit}.name`)
    if (line.kind === 'ascension') return isAscension(line.change!) ? t('run.desk.account.ascension', { n: line.change!.slice(1) }) : t('run.desk.account.complication')
    if (line.kind === 'draw') return t('run.desk.account.drawn')
    return line.kind === 'house' ? t(`run.creditors.${view.creditor}.name`) : t(`run.desk.account.${line.kind}`)
  }
  const signed = (amount: number) => `${amount > 0 ? '+' : '−'}${money(Math.abs(amount))}`
  return (
    <Paper title={t(`run.desk.account.${settled.result}`)} kind="slip"
      yes={{ label: t(`run.desk.account.${again ? 'again' : 'back'}`), disabled: !over, onPress: onDone }}>
      <p className="desk-soft">{t('run.desk.account.asked', { count: settled.asked })} · {t('run.desk.account.steps', { count: settled.steps })}</p>
      <div className="desk-ruler" role="img" aria-label={t('run.desk.account.ruler', { n: marks })}>
        {Array.from({ length: RULER }, (_, i) => (
          <i key={i} style={{ '--turn': `${((i * 53) % 31) - 15}deg` } as React.CSSProperties}>
            {i < marks && <svg viewBox="0 0 24 24" className={i < settled.steps ? undefined : 'fell'}><circle cx="12" cy="12" r="10.5" /><path d="M7 12.6l3.6 3.8L17.4 8" /></svg>}
          </i>
        ))}
      </div>
      <ul className="desk-lines">
        {heard.map((line, i) => written(line) && (
          <li key={i} className={line.amount > 0 ? 'desk-red' : undefined}>
            <span>{nameOf(line)}</span>
            <span className="desk-num">{[line.amount !== 0 && signed(line.amount), line.fichas !== 0 && `+${t('run.desk.fichasOf', { amount: money(line.fichas) })}`].filter(Boolean).join(' · ')}</span>
          </li>
        ))}
      </ul>
      {saved?.benefit && <p className="desk-soft">{t('run.desk.account.savedDeal', { name: t(`run.benefits.${saved.benefit}.name`) })}</p>}
      <p className="desk-sum" style={dangerOf(owing, view.limit) as React.CSSProperties}>
        <span>{t('run.desk.account.owe')}</span> <b ref={sum} className="desk-num" data-testid="sum" />
      </p>
      {again && settled.stop === 'boss' && <p>{t('run.desk.account.bossAgain')}</p>}
      {settled.fichas > 0 && (
        <p className="desk-earned" ref={plaque} aria-hidden={!over}><b className="desk-num">+{money(settled.fichas)}</b></p>
      )}
    </Paper>
  )
}
