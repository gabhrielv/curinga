import type { LastHand } from '../net/protocol'

type Translate = (key: string, options?: Record<string, unknown>) => string

/** Who won what, one line per pot: "A Rocha leva 820 com Flush" (the hand only when it was shown). */
export function potLines(t: Translate, last: LastHand, names: string[], format: (n: number) => string): string[] {
  const rank = (seat: number) => last.shown.find((s) => s.seat === seat)?.rank
  return last.pots.map((pot) => {
    const who = pot.winners.map((seat) => names[seat] ?? `#${seat + 1}`).join(', ')
    const best = pot.winners.length === 1 ? rank(pot.winners[0]!) : undefined
    return best
      ? t('rewards.potWithHand', { who, amount: format(pot.amount), hand: t(`poker.hands.${best}`) })
      : t('rewards.pot', { who, amount: format(pot.amount) })
  })
}
