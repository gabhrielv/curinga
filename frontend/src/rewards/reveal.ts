import type { HandOutcomeView, LastRound } from '../net/protocol'

type Translate = (key: string, options?: Record<string, unknown>) => string

/** When the dealer's last card is on the table, plus a beat (spec §5.2). */
export function dealerDoneMs(cards: number): number {
  return 300 + 350 * Math.max(0, cards - 2) + 350
}

export interface RevealStep {
  /** Dealer cards on the table, face up except the hole card until `flipped`. */
  shown: number
  flipped: boolean
  /** Dealer total, my hands and the other seats' results. */
  results: boolean
}

/** "+150", "−10" (a real minus sign) or "0", in the active language's digits. */
export function signed(n: number, format: (n: number) => string): string {
  return n > 0 ? `+${format(n)}` : n < 0 ? `−${format(-n)}` : format(0)
}

/** "Dealer estourou com 26", "Dealer fez 19" or "Dealer fez blackjack". */
export function dealerLine(t: Translate, dealer: LastRound['dealer']): string {
  if (dealer.natural) return t('rewards.dealerNatural')
  return dealer.busted ? t('rewards.dealerBust', { total: dealer.total }) : t('rewards.dealer', { total: dealer.total })
}

/** "Blackjack · +15", "Perdeu · −10", "Ganhou · Amaldiçoada · 0", "Empate": what a hand paid, curse included. */
export function handLine(t: Translate, hand: HandOutcomeView, format: (n: number) => string): string {
  return [t(`rewards.outcome.${hand.outcome}`),
    ...(hand.cursed ? [t('blackjack.cursed')] : []),
    ...(hand.outcome === 'push' && hand.delta === 0 ? [] : [signed(hand.delta, format)])].join(' · ')
}
