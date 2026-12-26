import { useLayoutEffect, useRef, useState } from 'react'
import type { HouseView } from '../../net/protocol'
import { dangerOf } from '../desk/danger'
import { aside, deskTimeline, write } from '../desk/motion'
import { Mark } from '../desk/Ruler'
import { ink } from '../desk/sounds'
import { useWords } from '../desk/words'

interface Props {
  /** Before the step; null: the fight just opened, and it only shows what I owe. */
  was: HouseView | null
  house: HouseView
  onGone: () => void
}

/** The strip of paper that slides out under the seal, and never stays: what I owe as a fight opens, and
 * each step as it is taken (the next mark stamped, the smaller sum written). */
export function Strip({ was, house, onGone }: Props) {
  const { t, money, owed } = useWords()
  const [step] = useState(() => (was ? { from: was.debt, to: house.debt, n: house.steps } : null))
  const [marked, setMarked] = useState(false)
  const paper = useRef<HTMLDivElement>(null)
  const sum = useRef<HTMLElement>(null)
  const gone = useRef(onGone)
  useLayoutEffect(() => { gone.current = onGone })

  useLayoutEffect(() => {
    sum.current!.textContent = owed(step?.from ?? house.debt)
    const strip = paper.current!
    return aside(async (on) => {
      ink('paper')
      await on.play(deskTimeline().fromTo(strip, { x: 250, rotation: 4 }, { x: 0, rotation: -0.8, duration: 0.34, ease: 'power3.out' }))
      if (step) {
        setMarked(true)
        await on.wait(0.15)
        ink('mark', step.n)
        if (step.from !== step.to) await write(sum.current!, owed(step.to), { host: strip })
        await on.read(0.5)
      } else await on.read(1.9)
      await on.play(deskTimeline().to(strip, { x: 250, rotation: 5, duration: 0.28, ease: 'power2.in' }))
      gone.current()
    })
  }, [step]) // eslint-disable-line react-hooks/exhaustive-deps -- one strip tells one thing

  return (
    <div ref={paper} className="house-strip" aria-hidden="true" style={dangerOf(marked && step ? step.to : step?.from ?? house.debt, house.limit) as React.CSSProperties}>
      <small>{step ? t('run.fight.strip.step', { n: step.n }) : t('run.fight.strip.owe')}</small>
      <b ref={sum} className="desk-num" />
      {step ? marked && <Mark turn={-9} fell /> : <span>{t('run.fight.of', { limit: money(house.limit) })}</span>}
    </div>
  )
}
