import type { useTranslation } from 'react-i18next'
import { SUITS, cardName, rankLabel, suitOf } from '../../../design/cards'
import type { ActionPayload, PokerView } from '../../../net/protocol'

/** What a choice is for, and what each pick sends. */
export type Choice =
  | { kind: 'wild'; index: number; cards: string[] }
  | { kind: 'preflop'; cards: string[] }
  | { kind: 'spy'; index: number; seats: number[] }

export interface Option { key: string; text: string; label: string; red: boolean; action: ActionPayload }

/** The options of a choice, worded; the table's key targets send the same actions. */
export function optionsOf(t: ReturnType<typeof useTranslation>['t'], c: Choice, name: (seat: number) => string): { title: string; options: Option[] } {
  const card = (code: string): Omit<Option, 'action'> => ({
    key: code, text: `${rankLabel(code)}${SUITS[suitOf(code)].glyph}`, red: SUITS[suitOf(code)].red,
    label: t('poker.chaos.wildOn', { card: cardName(t, code) }),
  })
  if (c.kind === 'wild') return { title: t('poker.chaos.wildWhich'), options: c.cards.map((code) => ({ ...card(code), action: { kind: 'play_card', index: c.index, card: code } })) }
  if (c.kind === 'preflop') return { title: t('poker.choice.title'), options: c.cards.map((code) => ({ ...card(code), action: { kind: 'choose_wild', card: code } })) }
  return {
    title: t('poker.chaos.spyWhom'),
    options: c.seats.map((seat) => ({ key: String(seat), text: name(seat), label: t('poker.chaos.spyOn', { name: name(seat) }), red: false, action: { kind: 'play_card', index: c.index, target: seat } })),
  }
}

/** The choice a view opens by itself: the flop's cards for the Coringa I played before the flop. */
export function forcedChoice(view: PokerView): Choice | null {
  const cards = view.you?.wild_choices
  return cards?.length ? { kind: 'preflop', cards } : null
}
