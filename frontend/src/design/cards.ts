/** Card codes come from the server view: rank (2-9, T, J, Q, K, A) + suit (S, H, D, C). */
const RANKS: Record<string, string> = { T: '10', J: 'J', Q: 'Q', K: 'K', A: 'A' }

export type SuitCode = 'S' | 'H' | 'D' | 'C'

// U+FE0E asks for text presentation, so iOS does not swap the suits for emoji.
export const SUITS: Record<SuitCode, { glyph: string; red: boolean }> = {
  S: { glyph: '♠︎', red: false },
  H: { glyph: '♥︎', red: true },
  D: { glyph: '♦︎', red: true },
  C: { glyph: '♣︎', red: false },
}

export function rankLabel(card: string): string {
  const rank = card[0] ?? '?'
  return RANKS[rank] ?? rank
}

export function suitOf(card: string): SuitCode {
  const suit = card[1]
  return suit === 'H' || suit === 'D' || suit === 'C' ? suit : 'S'
}

type Translate = (key: string, options?: Record<string, unknown>) => string

/** A card's spoken name ("7 de ouros", "rei de espadas"): what a card face and a choice of card both read. */
export function cardName(t: Translate, card: string): string {
  return t('cards.name', { rank: t(`cards.ranks.${card[0]}`, { defaultValue: rankLabel(card) }), suit: t(`cards.suits.${suitOf(card)}`) })
}
