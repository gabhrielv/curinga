/** A fight's pause (DESIGN.md §13): what I owe first, then a line for each sheet. The same on the
 * three tables. */

import { useLayoutEffect, useRef, useState } from 'react'
import type { Game, HouseView, RunView } from '../../net/protocol'
import { penOf } from '../art'
import { dangerOf } from '../desk/danger'
import { RULER, stopOf } from '../desk/geometry'
import { deskTimeline, play, shake, write } from '../desk/motion'
import { LeaveFor, Paper, Scroll } from '../desk/Paper'
import { Leaver, Line, MyDeals, Options } from '../desk/Pause'
import { Pen } from '../desk/Pen'
import { Ruler } from '../desk/Ruler'
import { ink } from '../desk/sounds'
import { upper, useWords } from '../desk/words'
import { baseId, isUpgraded } from '../../games/kit/cardId'
import { improvement } from '../../games/kit/cardWords'
import type { HouseCards } from './cards'

/** An ask the house took: my account at the press, and with the card in it. */
export interface Signed { from: HouseView; to: HouseView }
type Refusal = NonNullable<HouseView['why_not']> | 'early'

interface Props {
  game: Game
  /** My account as the table has told it. */
  house: HouseView
  /** The new sum is written on the slip before the table goes on. */
  signed: Signed | null
  /** Why not now; null when I may ask. */
  why: Refusal | null
  /** An ask is on its way. */
  sent: boolean
  run: RunView
  cards: HouseCards
  hand: readonly string[]
  onAsk: (pay: 'debt' | 'fichas') => void
  onClose: () => void
  onLeave: () => void
}

type Page = 'deals' | 'cards' | 'fight' | 'options'

export function Pause({ game, house, signed, why, sent, run, cards, hand, onAsk, onClose, onLeave }: Props) {
  const { t, money } = useWords()
  const [page, setPage] = useState<Page | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const pen = useRef<HTMLDivElement>(null)
  const back = () => setPage(null)
  const boss = run.path.at(-1) === 'boss'
  const rivals = stopOf(run, run.path.at(-1))?.foes ?? []
  return (
    <div className="desk over" data-creditor={run.creditor}>
      <div ref={stage} className="desk-stage">
        <div className="desk-dusk" />
        <div className="desk-papers">
          <Paper title={t('run.desk.owe', { to: t(`run.creditors.${run.creditor}.to`) })} kind="slip" onBack={onClose} backLabel={t('run.desk.pause.go')} staging={signed !== null}>
            <Account house={house} signed={signed} why={why} sent={sent} stage={stage} pen={pen} onAsk={onAsk} onSigned={onClose} />
            <div className="desk-index" inert={sent || signed !== null}>
              <Line name={t('run.desk.pause.deals')} onClick={() => setPage('deals')}
                value={run.slots === null ? String(run.used) : t('run.desk.pause.used', { used: run.used, slots: run.slots })} />
              <Line name={t('run.fight.cards.title')} value={String(house.cards.reduce((n, group) => n + group.cards.length, 0))} onClick={() => setPage('cards')} />
              <Line name={t('run.fight.this.line')} onClick={() => setPage('fight')}
                value={boss ? t(`run.bosses.${run.boss.id}.name`) : rivals.length === 1 ? t(`run.foes.${game}.${rivals[0]!.name}.name`) : ''} />
              <Line name={t('run.desk.pause.options')} onClick={() => setPage('options')} />
              <Leaver name={t('run.desk.pause.leave')} onLeave={onLeave} />
            </div>
          </Paper>
          {page === 'deals' && <MyDeals view={run} onBack={back} />}
          {page === 'cards' && <Cards house={house} cards={cards} hand={hand} onBack={back} />}
          {page === 'fight' && <ThisFight game={game} house={house} run={run} onBack={back} money={money} />}
          {page === 'options' && <Options onBack={back} />}
        </div>
        <Pen src={penOf(run.creditor)} at={pen} />
      </div>
    </div>
  )
}

interface AccountProps extends Pick<Props, 'house' | 'signed' | 'why' | 'sent' | 'onAsk'> {
  stage: React.RefObject<HTMLDivElement | null>
  pen: React.RefObject<HTMLDivElement | null>
  onSigned: () => void
}

/** The sum, the ruler and the ask. Once the ask is taken the pen writes the new sum over the old one,
 * a stamp falls, and the slip leaves. */
function Account({ house, signed, why, sent, stage, pen, onAsk, onSigned }: AccountProps) {
  const { t, money, owed } = useWords()
  const sum = useRef<HTMLElement>(null)
  const [first] = useState(house.debt)
  const [done, setDone] = useState(false)
  const debt = signed?.to.debt ?? house.debt

  // the sum belongs to the pen: React writes nothing in it
  useLayoutEffect(() => { sum.current!.textContent = owed(first) }, [owed, first])
  useLayoutEffect(() => {
    if (!signed) return
    let on = true
    const host = stage.current!, nib = pen.current!
    void (async () => {
      if (signed.to.debt !== signed.from.debt) {
        await play(deskTimeline().set(nib, { x: host.clientWidth + 40, y: 60, rotation: 40 }).fromTo(nib, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.12 }))
        if (!on) return
        await write(sum.current!, owed(signed.to.debt), { pen: nib, host })
        if (on) void play(deskTimeline().to(nib, { x: host.clientWidth + 120, autoAlpha: 0, duration: 0.3, ease: 'power2.in' }))
      }
      if (!on) return
      ink('press')
      shake(host, 4)
      await play(deskTimeline().to({}, { duration: 0.3 }))
      if (on) setDone(true)
    })()
    return () => { on = false }
  }, [signed, owed, stage, pen])

  const debtPays = house.pay.includes('debt'), fichasPay = house.pay.includes('fichas') && house.price > 0
  const off = sent || signed !== null
  return (
    <>
      <div className="desk-burn" style={dangerOf(debt, house.limit) as React.CSSProperties} />
      <p className="desk-owing" style={dangerOf(debt, house.limit) as React.CSSProperties}>
        <b ref={sum} className="desk-num" data-testid="sum" /> <span>{t('run.fight.of', { limit: money(house.limit) })}</span>
      </p>
      <Ruler marks={house.steps} />
      <p className="desk-soft">
        {house.steps >= RULER ? t('run.fight.all') : house.debt === 0 ? t('run.fight.free') : t('run.fight.next', { amount: money(house.next_step) })}
      </p>
      <button type="button" className="desk-ask" disabled={off || why !== null} onClick={() => onAsk(debtPays ? 'debt' : 'fichas')}>
        {why ? t(`run.fight.why.${why}`) : <>{t('run.fight.ask')} <b>{!house.price ? t('run.fight.gratis') : debtPays ? money(house.price) : t('run.fight.inFichas', { amount: money(house.price) })}</b></>}
      </button>
      {why === null && debtPays && fichasPay && house.purse !== null && (
        <button type="button" className="desk-quiet" disabled={off} onClick={() => onAsk('fichas')}>
          {t('run.fight.payFichas', { amount: money(house.price), purse: money(house.purse) })}
        </button>
      )}
      <LeaveFor then={done ? onSigned : null} />
    </>
  )
}

/** Every chaos card this game's house has, and how often the next one drawn is of each rarity. */
function Cards({ house, cards, hand, onBack }: { house: HouseView; cards: HouseCards; hand: readonly string[]; onBack: () => void }) {
  const { t } = useWords()
  /** What I hold of each card: the improved one, if I have it. */
  const mine = new Map([...hand].sort((a, b) => Number(isUpgraded(a)) - Number(isUpgraded(b))).map((id) => [baseId(id), id]))
  return (
    <Paper title={t('run.fight.cards.title')} over onBack={onBack}>
      <p className="desk-soft">{t('run.fight.cards.text', { count: house.shown })}</p>
      <Scroll>
        <div className="desk-list">
          {house.cards.map(({ rarity, percent, cards: ids }) => (
            <section key={rarity}>
              <h3>{t(`run.fight.cards.${rarity}`)} <small>{t('run.fight.cards.odds', { n: percent })}</small></h3>
              <ul>
                {ids.map((card) => {
                  const id = mine.get(card) ?? card, up = improvement(t, id)
                  return (
                    <li key={card} data-held={mine.has(card) || undefined}>
                      {cards.picture(id, 52)}
                      <div>
                        <b>{cards.name(id)}</b>
                        <p>{cards.rule(id)}</p>
                        {up && <p className="desk-up">{up}</p>}
                        {mine.has(card) && <p className="desk-red">{t('run.fight.cards.held')}</p>}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      </Scroll>
    </Paper>
  )
}

/** How this fight is won, against whom, and what a step, a win and a loss do. */
function ThisFight({ game, house, run, onBack, money }: { game: Game; house: HouseView; run: RunView; onBack: () => void; money: (n: number) => string }) {
  const { t, stopName } = useWords()
  const stop = stopOf(run, run.path.at(-1))
  if (!stop) return null
  const boss = stop.kind === 'boss', foes = boss ? [] : stop.foes ?? []
  const pays = stop.pays && t(stop.kind === 'elite' ? 'run.desk.slip.paysDeal' : 'run.desk.slip.pays', { low: money(stop.pays[0]), high: money(stop.pays[1]) })
  const facts: [string, string[]][] = [
    [t('run.fight.this.win'), [t(`run.fight.this.goal.${game}`, { count: Math.max(1, stop.foes?.length ?? 1) })]],
    boss ? [t('run.fight.this.rule'), [t(`run.bosses.${run.boss.id}.rule`, run.boss.numbers)]]
      : [t('run.fight.this.foe', { count: foes.length }), foes.map((foe) => `${t(`run.foes.${game}.${foe.name}.name`)}: ${t(`run.foes.${game}.${foe.name}.how`)}`)],
    [t('run.fight.this.step'), [[t(`run.fight.this.steps.${game}`), house.next_step > 0 && t('run.fight.this.takes', { amount: money(house.next_step) })].filter(Boolean).join(' ')]],
    [t('run.fight.this.won'), [boss ? t('run.fight.this.freed') : upper(pays ?? '')]],
    [t('run.fight.this.lost'), [boss ? t('run.fight.this.over') : upper(t('run.desk.slip.loses', { amount: money(stop.loss ?? run.defeat) }))]],
  ]
  return (
    <Paper title={boss ? t(`run.bosses.${run.boss.id}.name`) : stopName(stop)} kind="slip" over onBack={onBack}>
      <dl className="desk-facts">
        {facts.map(([what, lines]) => <div key={what}><dt>{what}</dt>{lines.map((line) => <dd key={line}>{line}</dd>)}</div>)}
      </dl>
    </Paper>
  )
}
