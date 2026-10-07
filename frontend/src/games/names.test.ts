import { describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import type { MatchSeat } from '../net/protocol'
import { seatNames } from './names'

const seat = (over: Partial<MatchSeat>): MatchSeat =>
  ({ kind: 'user', name: 'ana', user_id: 'u1', connected: true, bot_controlled: false, bot_style: null, ...over })

describe('seatNames', () => {
  const t = i18n.getFixedT('pt-BR')

  it('translates poker personalities and numbers repeated ones', () => {
    const seats = [
      seat({ kind: 'bot', name: 'Bot 1', user_id: null, bot_style: 'rock' }),
      seat({}),
      seat({ kind: 'bot', name: 'Bot 3', user_id: null, bot_style: 'maniac' }),
      seat({ kind: 'bot', name: 'Bot 4', user_id: null, bot_style: 'fisher' }),
      seat({ kind: 'bot', name: 'Bot 5', user_id: null, bot_style: 'rock' }),
    ]
    expect(seatNames(seats, t)).toEqual(['A Rocha', 'ana', 'O Maníaco', 'O Pescador', 'A Rocha 2'])
    expect(seatNames(seats, i18n.getFixedT('en'))[0]).toBe('The Rock')
  })

  it('keeps 21 bots numbered and marks a seat a bot plays for', () => {
    const seats = [seat({ kind: 'bot', name: 'Bot 2', user_id: null }), seat({ name: 'bia', bot_controlled: true })]
    expect(seatNames(seats, t)).toEqual(['Bot 2', 'bia (bot jogando)'])
  })
})
