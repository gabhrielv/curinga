import { useTranslation } from 'react-i18next'
import type { ChessView } from '../../../net/protocol'
import { cardWords, figureOf, isLegendary } from './deck'

/** My chaos cards: lacquered plaques on the table, each with its card's figure standing out of it. A tap
 * reads the whole rule at any time, also on the other side's turn. With room, the plaque has its own Jogar;
 * upright (the phone, a low window), only the rule has it. */
export function Hand({ view, upright, hidden = false, reading, onOpen, onPlay }: {
  view: ChessView
  /** Out of sight, while something else is asked of me: it comes back as it was, the focus included. */
  hidden?: boolean
  /** The figure over the name, in a narrow plaque. */
  upright: boolean
  /** The card whose rule is open. */
  reading: string | null
  onOpen: (id: string) => void
  onPlay: (index: number) => void
}) {
  const { t } = useTranslation()
  const you = view.you
  if (!you?.chaos_hand.length) return null
  return (
    <div className={`chess-plaques${upright ? ' upright' : ''}`} role="group" aria-label={t('chess.hand.label')} hidden={hidden}>
      {you.chaos_hand.map((id, i) => {
        const words = cardWords(t, id), idle = you.blocked[i] !== null
        return (
          <div key={id} className={`chess-plaque${idle ? ' idle' : ''}${isLegendary(id) ? ' legend' : ''}`}>
            <button type="button" className="chess-plaque-read" aria-expanded={reading === id} onClick={() => onOpen(id)}
              aria-label={t('chess.hand.read', { card: words.name })}>
              <img className="chess-fig" src={figureOf(id)} alt="" width={82} height={82} draggable={false} />
              <span>{words.short}</span>
            </button>
            {!upright && (
              <button type="button" className="chess-key" aria-disabled={idle} onClick={() => onPlay(i)}
                aria-label={t('chess.actions.playCard', { card: words.name })}>
                {t('chess.actions.play')}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
