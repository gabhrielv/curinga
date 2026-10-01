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
