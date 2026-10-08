import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { BevelButton } from '../../design/BevelButton'
import type { ActionPayload, PokerView } from '../../net/protocol'

/** My chaos cards with Jogar and Descartar, as the 21 has them. */
export function ChaosHand({ view, onAction, className, style }: {
  view: PokerView; onAction: (action: ActionPayload) => void; className?: string; style?: CSSProperties
}) {
  const { t } = useTranslation()
  const you = view.you
  if (!you || you.chaos_hand.length === 0) return null
  return (
    <div className={className} style={style}>
      <h3 className="text-sm font-bold">
        {you.legal.includes('discard_card') ? t('blackjack.discardTitle') : t('blackjack.chaosHand')}
      </h3>
      <ul className="mt-1 flex flex-wrap gap-2">
        {you.chaos_hand.map((card, index) => {
          const canPlay = you.legal.includes('play_card') && you.playable_cards.includes(index)
          const canDiscard = you.legal.includes('discard_card') && index < you.chaos_hand.length - 1
          return (
            <li key={`${card}-${index}`} className="flex items-center gap-2 rounded-lg border border-chaos-mint bg-chaos-ink px-2 py-1">
              <span className="text-sm font-semibold text-chaos-text">{t(`events.${card}.name`)}</span>
              {canPlay && <BevelButton size="sm" onClick={() => onAction({ kind: 'play_card', index })}>{t('blackjack.playCard')}</BevelButton>}
              {canDiscard && <BevelButton size="sm" variant="danger" onClick={() => onAction({ kind: 'discard_card', index })}>{t('blackjack.discard')}</BevelButton>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
