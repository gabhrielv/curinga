import { useEffect, useId, useRef, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { ChessView } from '../../../net/protocol'
import { improvement } from '../../kit/cardWords'
import { usePanelFocus } from '../usePanelFocus'
import { cardWords, isLegendary, rarityOf } from './deck'
import { cardFace } from './face'

/** A card's whole rule: the card itself, and beside it the words, why it cannot be played now, and Jogar
 * when it can. It covers part of the table but does not stop it: the match goes on around it. */
export function RulePanel({ id, index, view, onPlay, onClose }: {
  id: string
  /** Where the card is in my hand; -1 for one that is on the table. */
  index: number
  view: ChessView
  onPlay: (index: number) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const art = useRef<HTMLDivElement>(null), close = useRef<HTMLButtonElement>(null)
  const title = useId(), text = useId()
  usePanelFocus(close, onClose)
  const { name, line, rule } = cardWords(t, id), better = improvement(t, id)
  useEffect(() => { art.current?.replaceChildren(cardFace(id, { name, line })) }, [id, name, line])
  const block = index < 0 ? null : view.you?.blocked[index] ?? null
  return (
    <section className={`chess-rule${isLegendary(id) ? ' legend' : ''}`} role="dialog" aria-labelledby={title} aria-describedby={text}>
      <div ref={art} className="chess-rule-card" aria-hidden />
      <div className="chess-rule-words">
        {/* its longest word fits the column by its length, as the cartouche's name does */}
        <h3 id={title} style={{ '--letters': Math.max(...name.split(' ').map((word) => word.length)) } as CSSProperties}>{name}</h3>
        <p className="chess-rule-rarity">{t(`chess.rarity.${rarityOf(id)}`)}</p>
        <div id={text}>
          <p className="chess-rule-text">{rule}</p>
          {better && <p className="chess-rule-text up">{better}</p>}
        </div>
        {block && <p className="chess-rule-why" role="status">{t(`chess.why.${block}`, { card: name })}</p>}
        <div className="chess-rule-row">
          {index >= 0 && !block && <button type="button" className="chess-key" onClick={() => onPlay(index)}>{t('chess.actions.play')}</button>}
          <button ref={close} type="button" className="chess-btn" onClick={onClose}>{t('chess.hand.close')}</button>
        </div>
      </div>
    </section>
  )
}
