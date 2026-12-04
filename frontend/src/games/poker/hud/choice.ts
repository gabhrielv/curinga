import type { useTranslation } from 'react-i18next'
import { SUITS, cardName, rankLabel, suitOf } from '../../../design/cards'
import type { ActionPayload } from '../../../net/protocol'

/** What a choice is for, and what each pick sends. */
export type Choice =
  | { kind: 'wild'; index: number; cards: string[] }
  | { kind: 'spy'; index: number; seats: number[] }
  /** The Troca: which of my cards goes (my hole cards, as the server lists them). */
  | { kind: 'swap'; index: number; cards: string[] }

export interface Option { key: string; text: string; label: string; red: boolean; action: ActionPayload }

/** The options of a choice, worded; the table's key targets send the same actions. */
export function optionsOf(t: ReturnType<typeof useTranslation>['t'], c: Choice, name: (seat: number) => string): { title: string; options: Option[] } {
  const card = (code: string, label: string): Omit<Option, 'action'> => ({
    key: code, text: `${rankLabel(code)}${SUITS[suitOf(code)].glyph}`, red: SUITS[suitOf(code)].red,
    label: t(label, { card: cardName(t, code) }),
  })
  if (c.kind === 'wild' || c.kind === 'swap') {
    const [title, label] = c.kind === 'wild' ? ['poker.chaos.wildWhich', 'poker.chaos.wildOn'] : ['poker.chaos.swapWhich', 'poker.chaos.swapOut']
    return { title: t(title), options: c.cards.map((code) => ({ ...card(code, label), action: { kind: 'play_card', index: c.index, card: code } })) }
  }
  return {
    title: t('poker.chaos.spyWhom'),
    options: c.seats.map((seat) => ({ key: String(seat), text: name(seat), label: t('poker.chaos.spyOn', { name: name(seat) }), red: false, action: { kind: 'play_card', index: c.index, target: seat } })),
  }
}
