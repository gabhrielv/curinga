import { renderHook } from '@testing-library/react'
import { isValidElement } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { useHouseCards as useBlackjack } from '../../games/blackjack/houseCards'
import { useHouseCards as useChess } from '../../games/chess/houseCards'
import { useHouseCards as usePoker } from '../../games/poker/houseCards'
import { i18n } from '../../i18n'

const GAMES = [['poker', usePoker, 'poker.swap', 'Troca'], ['blackjack', useBlackjack, 'blackjack.white_flag', 'Bandeira branca'], ['chess', useChess, 'chess.lava', 'Lava']] as const

describe("a game's cards on the house's papers", () => {
  beforeEach(async () => { await i18n.changeLanguage('pt-BR') })

  it.each(GAMES)('%s: an improved card is named and drawn as one, and keeps the rule it had', (_, useCards, id, name) => {
    const cards = renderHook(() => useCards()).result.current
    expect([cards.name(id), cards.name(`${id}+`)]).toEqual([name, `${name}+`])
    expect(cards.rule(id)).not.toContain('events.')
    expect(cards.rule(`${id}+`)).toBe(cards.rule(id))
    expect(cards.brief(`${id}+`)).toBe(cards.brief(id))
    const [plain, better] = [cards.picture(id, 150), cards.picture(`${id}+`, 150)]
    expect(isValidElement(plain) && isValidElement(better)).toBe(true)
    expect((better as { props: object }).props).not.toEqual((plain as { props: object }).props)
  })
})
