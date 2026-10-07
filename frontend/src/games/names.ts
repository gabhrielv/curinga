import type { MatchSeat } from '../net/protocol'

type Translate = (key: string, options?: Record<string, unknown>) => string

/**
 * What the table calls each seat: the player's name, "(bot jogando)" while a bot plays for them,
 * a poker bot's translated personality ("O Maníaco", a second one "O Maníaco 2") or "Bot 3".
 */
export function seatNames(seats: MatchSeat[], t: Translate): string[] {
  const seen = new Map<string, number>()
  return seats.map((seat) => {
    if (seat.kind === 'bot') {
      if (!seat.bot_style) return `${t('room.bot')} ${seat.name.replace(/\D/g, '')}`
      const name = t(`poker.bots.${seat.bot_style}`)
      const n = (seen.get(name) ?? 0) + 1
      seen.set(name, n)
      return n > 1 ? `${name} ${n}` : name
    }
    return seat.bot_controlled ? `${seat.name} (${t('room.botPlaying')})` : seat.name
  })
}
