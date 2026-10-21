import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BevelButton } from '../../design/BevelButton'
import { SUITS, cardName, rankLabel, suitOf } from '../../design/cards'
import { cx } from '../../design/cx'
import type { ActionPayload, PokerCardNeeds, PokerView } from '../../net/protocol'

type Translate = ReturnType<typeof useTranslation>['t']
/** What a choice adds to `play_card`. */
type Chosen = { card: string } | { target: number }
interface Option { key: string; text: string; label: string; chosen: Chosen }

/** The choice a card asks for, worded: a Coringa's board cards, or the opponents an Espiã may spy. */
function choiceOf(t: Translate, needs: PokerCardNeeds, name: (seat: number) => string): { question: string; options: Option[] } | null {
  if (needs.card?.length) {
    return {
      question: t('poker.chaos.wildWhich'),
      options: needs.card.map((card) => ({
        key: card, text: `${rankLabel(card)}${SUITS[suitOf(card)].glyph}`,
        label: t('poker.chaos.wildOn', { card: cardName(t, card) }), chosen: { card },
      })),
    }
  }
  if (needs.target?.length) {
    return {
      question: t('poker.chaos.spyWhom'),
      options: needs.target.map((seat) => ({
        key: String(seat), text: name(seat), label: t('poker.chaos.spyOn', { name: name(seat) }), chosen: { target: seat },
      })),
    }
  }
  return null
}

/**
 * My chaos cards (spec F2 §3.5): Jogar plays a card at once, on my turn. A card that asks for a
 * choice (the server's `you.needs`) first opens it under the card: a Coringa, which board card; an
 * Espiã facing two or more opponents, whom to spy. What can be played and chosen is the view's alone.
 * While a choice is open the hand shows only that card, and says so with `data-choosing`, so the
 * desktop table can let it grow upward from my cards.
 */
export function ChaosHand({ view, name, onAction, className }: {
  view: PokerView
  /** A seat's name, as the table shows it. */
  name: (seat: number) => string
  onAction: (action: ActionPayload) => void
  className?: string
}) {
  const { t } = useTranslation()
  const id = useId()
  const [opened, setOpened] = useState<{ index: number; moment: string } | null>(null)
  const you = view.you
  if (!you || you.chaos_hand.length === 0) return null
  // A choice belongs to the moment it opened in: a bet anywhere in the hand, or a new hand, closes it.
  const moment = `${view.hand}:${view.history.length}`
  const cards = you.chaos_hand.map((card, index) => {
    const playable = you.legal.includes('play_card') && you.playable_cards.includes(index)
    return { card, index, playable, choice: playable ? choiceOf(t, you.needs[index] ?? {}, name) : null }
  })
  const open = cards.find((c) => c.choice && opened?.index === c.index && opened.moment === moment)
  const play = (index: number, chosen?: Chosen) => {
    setOpened(null)
    onAction({ kind: 'play_card', index, ...chosen })
  }
  return (
    <div className={className} data-choosing={open ? '' : undefined}>
      {!open && <h3 className="mb-1 text-sm font-bold">{t('blackjack.chaosHand')}</h3>}
      <ul className="flex flex-wrap gap-2">
        {(open ? [open] : cards).map(({ card, index, playable, choice }) => {
          const isOpen = open?.index === index
          return (
            <li key={`${card}-${index}`} className={cx('rounded-lg border border-chaos-mint bg-chaos-ink px-2 py-1', isOpen && 'basis-full')}>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-chaos-text">{t(`events.${card}.name`)}</span>
                {playable && (
                  <BevelButton id={`${id}-play-${index}`} size="sm" aria-expanded={choice ? isOpen : undefined}
                    aria-controls={isOpen ? `${id}-choice` : undefined}
                    onClick={() => (choice ? setOpened(isOpen ? null : { index, moment }) : play(index))}>
                    {t('blackjack.playCard')}
                  </BevelButton>
                )}
              </div>
              {isOpen && choice && (
                <div id={`${id}-choice`} role="group" aria-labelledby={`${id}-question`} className="flex flex-col gap-1.5 pt-1 pb-1.5">
                  <p id={`${id}-question`} className="text-sm font-semibold text-chaos-text">{choice.question}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {choice.options.map((option) => (
                      <BevelButton key={option.key} size="sm" variant="secondary" className="max-w-full tabular-nums" aria-label={option.label}
                        onClick={() => play(index, option.chosen)}>
                        <span className="min-w-0 truncate">{option.text}</span>
                      </BevelButton>
                    ))}
                    <BevelButton size="sm" variant="secondary"
                      onClick={() => { setOpened(null); document.getElementById(`${id}-play-${index}`)?.focus() }}>
                      {t('common.back')}
                    </BevelButton>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
