import { gsap } from 'gsap'
import { useLayoutEffect, useRef, useState } from 'react'
import type { HouseView } from '../../net/protocol'
import { sample, sound } from '../../games/kit/audio'
import { aside, deskTimeline } from '../desk/motion'
import { improvement } from '../../games/kit/cardWords'
import { useWords } from '../desk/words'
import type { HouseCards } from './cards'

interface Props {
  house: HouseView
  cards: HouseCards
  /** I am reading my own cards: the offer waits. */
  hidden: boolean
  /** My choice is on its way. */
  sent: boolean
  /** The card I kept, once the server says it is mine: the others go back, it goes to my hand. */
  taken: number | null
  onTake: (index: number) => void
  onSwap: () => void
  onGone: () => void
}

/** "A casa oferece": the cards I asked for, dealt from the house's side and turned face up. I keep one. */
export function Offer({ house, cards, hidden, sent, taken, onTake, onSwap, onGone }: Props) {
  const { t } = useWords()
  const box = useRef<HTMLElement>(null)
  const gone = useRef(onGone)
  useLayoutEffect(() => { gone.current = onGone })
  const leaving = taken !== null
  /** I put it aside to read the table. */
  const [away, setAway] = useState(false)
  const many = house.offer.length > 2, width = many ? 108 : 150

  useLayoutEffect(() => {
    const dealt = [...box.current!.querySelectorAll<HTMLElement>('.house-card')]
    box.current!.focus({ preventScroll: true })
    sample('card-slide', 0.6)
    return aside(async (on) => {
      const deal = deskTimeline()
      deal.fromTo(dealt, { y: -window.innerHeight * 0.6, rotation: 14 }, { y: 0, rotation: 0, duration: 0.5, stagger: 0.13, ease: 'power3.out' })
      deal.fromTo(dealt.map((card) => card.firstElementChild), { rotationY: 180 }, { rotationY: 0, duration: 0.42, stagger: 0.13, ease: 'power2.inOut' }, 0.3)
      await on.play(deal)
    })
  }, [])

  useLayoutEffect(() => {
    if (taken === null) return
    const dealt = [...box.current!.querySelectorAll<HTMLElement>('.house-card')]
    sound('chord')
    return aside(async (on) => {
      const leave = deskTimeline()
      dealt.forEach((card, i) => {
        gsap.killTweensOf(card)
        if (i === taken) leave.to(card, { y: window.innerHeight * 0.4, scale: 0.4, opacity: 0, duration: 0.34, ease: 'power2.in' }, 0)
        else leave.to(card, { y: -window.innerHeight * 0.6, rotation: -10, duration: 0.34, ease: 'power2.in' }, 0)
      })
      await on.play(leave)
      gone.current()
    })
  }, [taken])

  return (
    <section ref={box} className="house-offer" aria-label={t('run.fight.offer.title')} tabIndex={-1} hidden={hidden} data-leaving={leaving || undefined} data-away={away || undefined}
      style={{ '--card': `min(${width}px, ${many ? 14 : 23}dvh)` } as React.CSSProperties}>
      <h2 hidden={away}>{t('run.fight.offer.title')}</h2>
      <div className="house-row" hidden={away}>
        {house.offer.map(({ card_id: id, playable }, i) => (
          <div key={id} className="house-choice">
            <span className="house-card"><span><span>{cards.picture(id, width)}</span><span>{cards.back(width)}</span></span></span>
            <h3 className="sr-only">{cards.name(id)}</h3>
            <p>{cards.brief(id)}{improvement(t, id) && <b className="house-up">{improvement(t, id)}</b>}</p>
            <small data-now={playable || undefined}>{t(`run.fight.offer.${playable ? 'now' : 'later'}`)}</small>
            <button type="button" className="house-keep" aria-label={t('run.fight.offer.keepOne', { name: cards.name(id) })} disabled={sent || leaving} onClick={() => onTake(i)}>
              {t('run.fight.offer.keep')}
            </button>
          </div>
        ))}
      </div>
      <div className="house-links">
        {house.can_swap && !away && <button type="button" className="house-swap" disabled={sent || leaving} onClick={onSwap}>{t('run.fight.offer.swap')}</button>}
        <button type="button" className="house-swap" disabled={sent || leaving} onClick={() => setAway(!away)}>{t(`run.fight.offer.${away ? 'cards' : 'table'}`)}</button>
      </div>
    </section>
  )
}
