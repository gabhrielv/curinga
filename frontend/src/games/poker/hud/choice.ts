import type { useTranslation } from 'react-i18next'
import { SUITS, cardName, rankLabel, suitOf } from '../../../design/cards'
import type { ActionPayload } from '../../../net/protocol'

/** What a choice is for, and what each pick sends. */
export type Choice =
  /** The Coringa's board card. A Coringa+ has `more`, the cards for its second one, asked once `first` is chosen. */
  | { kind: 'wild'; index: number; cards: string[]; more?: string[]; first?: string }
  | { kind: 'spy'; index: number; seats: number[] }
  /** The Troca: which of my cards goes (my hole cards, as the server lists them). */
  | { kind: 'swap'; index: number; cards: string[] }
  /** A Três cartas+: which of the two it showed me I keep. */
  | { kind: 'pick'; cards: string[] }

export interface Option {
  key: string; text: string; label: string; red: boolean
  /** What it answers: an action to send, or the next question. */
  does: { send: ActionPayload } | { ask: Choice }
}

/** The options of a choice, worded; the table's key targets do the same. */
export function optionsOf(t: ReturnType<typeof useTranslation>['t'], c: Choice, name: (seat: number) => string): { title: string; options: Option[] } {
  const card = (code: string, label: string, does: Option['does']): Option => ({
    key: code, text: `${rankLabel(code)}${SUITS[suitOf(code)].glyph}`, red: SUITS[suitOf(code)].red,
    label: t(label, { card: cardName(t, code) }), does,
  })
  if (c.kind === 'wild') {
    const { index, first } = c
    if (first === undefined) return {
      title: t('poker.chaos.wildWhich'),
      options: c.cards.map((code) => card(code, 'poker.chaos.wildOn', c.more ? { ask: { ...c, first: code } } : { send: { kind: 'play_card', index, card: code } })),
    }
    return {
      title: t('poker.chaos.wildWhich2', { card: cardName(t, first) }),
      options: (c.more ?? []).filter((code) => code !== first).map((code) => card(code, 'poker.chaos.wildOn', { send: { kind: 'play_card', index, card: first, card2: code } })),
    }
  }
  if (c.kind === 'swap') return {
    title: t('poker.chaos.swapWhich'),
    options: c.cards.map((code) => card(code, 'poker.chaos.swapOut', { send: { kind: 'play_card', index: c.index, card: code } })),
  }
  if (c.kind === 'pick') return {
    title: t('poker.chaos.keepWhich'),
    options: c.cards.map((code, index) => card(code, 'poker.chaos.keep', { send: { kind: 'pick_card', index } })),
  }
  return {
    title: t('poker.chaos.spyWhom'),
    options: c.seats.map((seat) => ({ key: String(seat), text: name(seat), label: t('poker.chaos.spyOn', { name: name(seat) }), red: false, does: { send: { kind: 'play_card', index: c.index, target: seat } } })),
  }
}
