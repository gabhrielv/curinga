import { type CSSProperties, useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { play } from '../../audio/sfx'
import { cardName } from '../../design/cards'
import { cx } from '../../design/cx'
import { PlayingCard } from '../../design/PlayingCard'
import type { ActionPayload, PokerView } from '../../net/protocol'

/**
 * The card of the Coringa I played before the flop (spec F2 §4): the flop is out, the hand waits for
 * me, and I tap the flop card that becomes my wild. The cards are the server's `you.wild_choices`,
 * given only to the seat choosing now; without them there is nothing to show.
 */
export function WildChoice({ view, onAction, className }: {
  view: PokerView
  onAction: (action: ActionPayload) => void
  className?: string
}) {
  const { t } = useTranslation()
  const id = useId()
  const first = useRef<HTMLButtonElement>(null)
  const choices = view.you?.wild_choices ?? []
  const open = choices.length > 0
  useEffect(() => {
    // The bet buttons I last used left with the betting: the choice takes that lost focus, never anyone else's.
    const lost = document.activeElement === null || document.activeElement === document.body
    if (open && lost) first.current?.focus()
  }, [open])
  if (!open) return null
  const choose = (card: string) => {
    play('click')
    onAction({ kind: 'choose_wild', card })
  }
  return (
    <div role="group" aria-labelledby={`${id}-title`}
      className={cx('flex flex-col gap-2 rounded-[10px] border border-chaos-mint bg-chaos-ink p-3', className)}>
      <p id={`${id}-title`} className="text-center text-sm font-semibold text-balance text-chaos-text">{t('poker.choice.title')}</p>
      <div className="flex justify-center gap-2">
        {choices.map((card, i) => (
          <button key={card} ref={i === 0 ? first : undefined} type="button" aria-label={cardName(t, card)}
            onClick={() => choose(card)} style={{ '--i': i } as CSSProperties}
            className="wild-option grid min-h-11 min-w-11 place-items-center rounded-lg p-1.5 transition-[translate] duration-150 ease-snappy hover:-translate-y-1 active:translate-y-0.5 focus-visible:outline-chaos-mint">
            <PlayingCard card={card} size="hand" />
          </button>
        ))}
      </div>
    </div>
  )
}
