import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SFX } from '../audio'
import { STAGE_SECONDS } from './common'
import { cardWords } from './deck'
import { cardBack, cardFace } from './face'

/** The other side plays a card: one of the backs beside its name flies up, turns and stands before me
 * about a second. A tap anywhere goes on at once. Whoever shows it takes it away (`STAGE_SECONDS`). */
export function StageCard({ id, who, from, onSkip }: {
  id: string
  /** The player's name. */
  who: string
  /** Where the card comes from: the backs beside that name. */
  from: () => DOMRect | undefined
  onSkip: () => void
}) {
  const { t } = useTranslation()
  const place = useRef<HTMLSpanElement>(null), front = useRef<HTMLSpanElement>(null), rear = useRef<HTMLSpanElement>(null)
  const [start, setStart] = useState({ x: 0, y: 0 })
  const { name, line, does } = cardWords(t, id)
  useLayoutEffect(() => {
    const to = place.current?.getBoundingClientRect(), back = from()
    if (to && back) setStart({ x: back.left + back.width / 2 - to.left - to.width / 2, y: back.top + back.height / 2 - to.top - to.height / 2 })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { front.current?.replaceChildren(cardFace(id, { name, line })) }, [id, name, line])
  useEffect(() => {
    rear.current?.replaceChildren(cardBack())
    SFX.whoosh(0.4, 400, 1600, 0.14)
    const turned = window.setTimeout(() => { SFX.tick(4); SFX.sparkle() }, 450)
    return () => window.clearTimeout(turned)
  }, [])
  const plays = t('chess.hand.plays', { who, card: name })
  return (
    <button type="button" className="chess-stage-card" onClick={onSkip} aria-label={`${plays}. ${does}`}
      style={{ '--from-x': `${start.x}px`, '--from-y': `${start.y}px`, '--stage': `${STAGE_SECONDS}s` } as CSSProperties}>
      <span ref={place} className="chess-stage-place" aria-hidden>
        <span className="chess-stage-flip">
          <span ref={front} />
          <span ref={rear} className="rear" />
        </span>
      </span>
      <span className="chess-stage-by" aria-hidden>{plays}</span>
    </button>
  )
}
