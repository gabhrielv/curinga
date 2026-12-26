import { describe, expect, it } from 'vitest'
import en from '../../i18n/en.json'
import pt from '../../i18n/pt-BR.json'
import { i18n } from '../../i18n'
import { improvement, named } from './cardWords'

describe('what an improved card says', () => {
  it('its name carries the "+"', () => {
    expect(named('Troca', 'poker.swap+')).toBe('Troca+')
    expect(named('Troca', 'poker.swap')).toBe('Troca')
  })

  it('what the improvement adds follows its rule, and a card as it came adds nothing', async () => {
    await i18n.changeLanguage('pt-BR')
    expect(improvement(i18n.t, 'poker.swap+')).toBe('Melhorada: troca as duas.')
    expect(improvement(i18n.t, 'poker.swap')).toBeNull()
  })

  it.each([['pt-BR', pt], ['en', en]] as const)('%s: every painted card has the two lines of its improved face, short enough to read', (_, words) => {
    for (const game of ['poker', 'blackjack'] as const) {
      const faces = words[game].table.face as Record<string, Record<string, string>>
      expect(Object.keys(faces)).toHaveLength(10)
      for (const [card, face] of Object.entries(faces)) {
        for (const line of [face.up1, face.up2]) {
          expect(line, `${game}.${card}`).toBeTruthy()
          // the jumbo face writes its rule at 30 px or more, about 18 letters across
          expect(line!.length, `${game}.${card}: ${line}`).toBeLessThanOrEqual(18)
        }
      }
    }
  })
})
