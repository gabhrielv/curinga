import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BevelButton } from '../../design/BevelButton'
import type { ActionPayload, BlackjackView } from '../../net/protocol'
import { EVENT } from './scene/model'
import { baseId } from '../kit/cardId'
import { improvement, named } from '../kit/cardWords'
import { whyNot } from './scene/why'
import { cardKey } from './words'

/**
 * The desktop's chaos hand (DESIGN.md §12): each card with its whole rule, and
 * how to play it, or why not now. A card that takes a number has a button for each; one that may go to
 * more than one of my hands asks which. The Seguro sits with the actions, once a card busts my hand.
 */
export function ChaosHand({ view, send }: { view: BlackjackView; send: (action: ActionPayload) => void }) {
  const { t } = useTranslation()
  /** The card asking for a hand, and what I held then: another view with other cards asks nothing. */
  const [asking, setAsking] = useState<{ index: number; held: string } | null>(null)
  const you = view.you!, held = you.chaos_hand.join()
  const discarding = you.legal.includes('discard_card')
  const play = (o: { index: number; choice?: number; hand?: number }) => {
    setAsking(null)
    send({ kind: 'play_card', ...o })
  }
  return (
    <div>
      <h3 className="text-sm font-bold">{t(discarding ? 'blackjack.discardTitle' : 'blackjack.chaosHand')}</h3>
      <ul className="mt-1 grid gap-2 sm:grid-cols-2">
        {you.chaos_hand.map((id, index) => {
          const name = named(t(`${cardKey('face', id)}.name`), id), better = improvement(t, id), why = whyNot(view, index), needs = you.needs[index]
          const inBar = baseId(id) === EVENT.insurance
          const which = asking?.index === index && asking.held === held && why === null ? needs?.hand : undefined
          return (
            <li key={`${id}-${index}`} aria-label={name} className="flex flex-col gap-1.5 rounded-lg border border-chaos-mint bg-chaos-ink p-2.5 text-chaos-text">
              <b className="font-display font-normal text-chaos-mint">{name}</b>
              <p className="text-sm">{t(cardKey('rule', id))} {better && <b className="text-chaos-mint">{better}</b>}</p>
              {discarding ? (index < you.chaos_hand.length - 1 && (
                <BevelButton size="sm" variant="danger" className="self-start" onClick={() => send({ kind: 'discard_card', index })}>{t('blackjack.discard')}</BevelButton>
              )) : why !== null ? <p className="text-xs">{t(`blackjack.table.why.${why}`, { target: view.target })}</p>
                : !inBar && (
                  <div className="flex flex-wrap items-center gap-2">
                    {which ? (
                      <>
                        <span className="w-full text-sm font-semibold">{t('blackjack.table.hud.whichHand')}</span>
                        {which.map((hand) => (
                          <BevelButton key={hand} size="sm" variant="secondary" onClick={() => play({ index, hand })}>
                            {t('blackjack.table.choice.hand', { n: hand + 1, total: view.seats[you.seat]?.hands[hand]?.total ?? '' })}
                          </BevelButton>
                        ))}
                        <BevelButton size="sm" variant="secondary" onClick={() => setAsking(null)}>{t('blackjack.table.hud.back')}</BevelButton>
                      </>
                    ) : needs?.choice ? needs.choice.map((n) => (
                      <BevelButton key={n} size="sm" variant="secondary" onClick={() => play({ index, choice: n })}>
                        {t(`blackjack.table.choice.${baseId(id) === EVENT.moving ? 'limit' : n > 17 ? 'hits' : 'stands'}`, { n })}
                      </BevelButton>
                    )) : (
                      <BevelButton size="sm" variant="secondary" onClick={() => ((needs?.hand?.length ?? 0) > 1 ? setAsking({ index, held }) : play({ index }))}>{t('blackjack.playCard')}</BevelButton>
                    )}
                  </div>
                )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
