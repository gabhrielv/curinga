import type { PokerView } from '../../net/protocol'

type You = NonNullable<PokerView['you']>

/** "Raise to" targets of the ½ pot, pot and all-in presets, inside the seat's legal range. */
export function presets(view: PokerView, you: You): { half: number; pot: number; max: number } {
  const clamp = (n: number) => Math.max(you.raise.min, Math.min(you.raise.max, Math.round(n)))
  const afterCall = view.pot + you.to_call
  return { half: clamp(view.current_bet + afterCall / 2), pot: clamp(view.current_bet + afterCall), max: you.raise.max }
}
