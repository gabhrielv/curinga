/** The three ends of an account: QUITADO, COBRADO, and the bill torn in two (DESIGN.md §13). */

import { asset } from '../../../app/asset'
import { gsap } from 'gsap'
import { useLayoutEffect, useRef } from 'react'
import type { RunView, Settled } from '../../../net/protocol'
import type { Layout } from '../geometry'
import { deskTimeline, shake, slideIn, staged } from '../motion'
import { ink, ring } from '../sounds'
import { useWords } from '../words'

interface RubberProps {
  paid: boolean
  layout: Layout
  /** The debt is wiped: the page may write it. */
  onTurn: () => void
  onDone: () => void
}

/** The creditor's rubber stamp comes down on the page, by hand, and leaves its word there. */
export function Rubber({ paid, layout, onTurn, onDone }: RubberProps) {
  const { t } = useWords()
  const word = useRef<HTMLParagraphElement>(null)
  const hand = useRef<HTMLImageElement>(null)
  const place = useRef({ x: 162 * layout.k, y: paid ? 110 * layout.k : layout.page.height * 0.52, rotation: paid ? -8 : -13 })
  const told = useRef({ onTurn, onDone })
  useLayoutEffect(() => { told.current = { onTurn, onDone } })

  useLayoutEffect(() => {
    const { x, y, rotation } = place.current
    const stage = word.current!.closest<HTMLElement>('.desk-stage')!
    gsap.set(word.current, { xPercent: -50, yPercent: -50, x, y, rotation, opacity: 0 })
    gsap.set(hand.current, { xPercent: -50, yPercent: -50, x: x + 90, y: y + 330, rotation: rotation + 16, scale: 1.5, opacity: 0 })
    return staged(async (on) => {
      if (paid) await on.wait(0.5)
      else {
        // the pen writes what I owe between two heartbeats
        ring('heartbeat')
        await on.wait(1.1)
        ring('heartbeat')
        await on.wait(0.5)
      }
      await on.play(deskTimeline()
        .set(hand.current, { opacity: 1 })
        .to(hand.current, { x, y, rotation, scale: 1.34, duration: 0.42, ease: 'power2.out' })
        .to(hand.current, { scale: 1, duration: 0.11, ease: 'power4.in' }, '+=0.16')
        .call(() => { ink('slam'); shake(stage, 14) })
        .set(word.current, { opacity: 1 })
        .to(hand.current, { scale: 1.02, duration: 0.2 }))
      void on.play(deskTimeline()
        .to(hand.current, { scale: 1.45, x: x + 60, y: y - 60, duration: 0.24, ease: 'power2.out' })
        .to(hand.current, { x: x + 420, y: y - 200, opacity: 0, duration: 0.36, ease: 'power2.in' }))
      if (paid) {
        await on.wait(0.6)
        ring('fanfare')
        told.current.onTurn()
      }
      await on.read(paid ? 1.9 : 1.3)
      told.current.onDone()
    })
  }, [paid])

  return (
    <>
      <p className={`desk-rubber${paid ? ' paid' : ''}`} ref={word}>{t(`run.desk.end.${paid ? 'paid' : 'collected'}`)}</p>
      <img className="desk-hand" ref={hand} src={asset('run/stamp.webp')} alt="" />
    </>
  )
}

/** The run is won: my bill, with nothing left on it, torn in two. */
export function Bill({ view, onDone }: { view: RunView; onDone: () => void }) {
  const { t } = useWords()
  const whole = useRef<HTMLDivElement>(null)
  const done = useRef(onDone)
  useLayoutEffect(() => { done.current = onDone })
  useLayoutEffect(() => {
    const bill = whole.current!, [left, right] = [...bill.children] as [HTMLElement, HTMLElement]
    const stage = bill.closest<HTMLElement>('.desk-stage')!
    void slideIn(bill, stage.clientHeight, 0)
    return staged(async (on) => {
      await on.wait(0.5)
      await on.read(1.25)
      ink('tear')
      shake(stage, 7)
      await on.play(deskTimeline()
        .to(left, { x: -26, rotation: -5, duration: 0.24, ease: 'power2.out' }, 0)
        .to(right, { x: 26, rotation: 6, duration: 0.24, ease: 'power2.out' }, 0))
      await on.wait(0.4)
      const down = stage.clientHeight
      await on.play(deskTimeline()
        .to(left, { x: -90, y: down, rotation: -38, duration: 0.62, ease: 'power2.in' }, 0)
        .to(right, { x: 110, y: down, rotation: 46, duration: 0.7, ease: 'power2.in' }, 0.05))
      done.current()
    })
  }, [])
  const half = (
    <>
      <h2>{t('run.desk.end.bill')}</h2>
      <p className="desk-soft">{t('run.desk.end.billText', { to: t(`run.creditors.${view.creditor}.to`) })}</p>
      <p className="desk-sum"><span>{t('run.desk.end.left')}</span><b className="desk-num">{t('run.desk.nothing')}</b></p>
    </>
  )
  return (
    <div className="desk-bill" ref={whole}>
      <div className="desk-paper slip" role="status" aria-label={t('run.desk.end.bill')}>{half}</div>
      <div className="desk-paper slip" aria-hidden="true">{half}</div>
    </div>
  )
}

/** The seed told at the end, and whether it is the one the run was promised with (null: being checked). */
export interface Proof { seed: string; ok: boolean | null }

/** What the closed ledger says of the run. */
export function EndFace({ view, emblem, onAgain, proof }: { view: RunView; emblem: string; onAgain?: () => void; proof?: Proof }) {
  const { t, money, owed, level } = useWords()
  const floor = view.path.length
  const atBoss = 'stop' in view.settled && (view.settled as Settled).stop === 'boss'
  const lines: [string, string | number][] = [
    ['level', level(view.ascension, view.infinite)], ['act', view.act],
    ...(view.won || atBoss ? [] : [['floor', floor] satisfies [string, number]]),
    ['deals', view.deals.length],
    view.won ? ['fichas', money(view.fichas)] : ['debt', owed(view.debt)],
  ]
  return (
    <>
      <h1>{t(`run.desk.end.${view.won ? 'won' : 'lost'}`)}</h1>
      <p>{view.won ? t('run.desk.end.wonText') : atBoss ? t('run.desk.end.lostBoss', { name: t(`run.bosses.${view.boss.id}.name`) })
        : view.debt > view.limit ? t('run.desk.end.lostLimit', { floor }) : t('run.desk.end.lostText')}</p>
      <div className="desk-pick"><span /><img src={emblem} alt="" /><span /></div>
      <dl>{lines.flatMap(([name, value]) => [<dt key={name}>{t(`run.desk.end.${name}`)}</dt>, <dd key={`${name} is`} className="desk-num">{value}</dd>])}</dl>
      {proof && (
        <p className="desk-proof" data-bad={proof.ok === false || undefined}>
          <span role="status">{proof.ok !== null && t(`run.desk.end.${proof.ok ? 'fair' : 'unfair'}`)}</span>
          <code translate="no">{proof.seed}</code>
        </p>
      )}
      {onAgain && <button type="button" className="desk-plate" onClick={onAgain}>{t(`run.desk.end.${view.won ? 'new' : 'again'}`)}</button>}
    </>
  )
}
