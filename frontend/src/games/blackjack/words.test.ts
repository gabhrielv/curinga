import { describe, expect, it } from 'vitest'
import { i18n } from '../../i18n'
import { printLines } from './scene/print'
import { cardFaces, makeWords } from './words'

const format = (n: number) => new Intl.NumberFormat('pt-BR').format(n)

describe("the 21 table's words", () => {
  it('prints the rules as the spec writes them, in Portuguese', async () => {
    await i18n.changeLanguage('pt-BR')
    const w = makeWords(i18n.t.bind(i18n), format)
    expect(printLines(21, 17, null, w.print).map((l) => l.text)).toEqual(['BLACKJACK PAGA 3 PARA 2', 'O DEALER PARA EM 17'])
    expect(printLines(19, 15, null, w.print)[0].text).toBe('19 EM DUAS PAGA 3 PARA 2')
    expect(printLines(25, 21, null, w.print)[0].text).toBe('ALVO 25 · SEM BLACKJACK')
    expect(printLines(21, 18, 'hit_to_18', w.print)[1].text).toBe('O DEALER PEDE ATÉ 18')
    expect(printLines(21, 15, 'stand_on_15', w.print)[1].text).toBe('O DEALER PARA NO 15')
    // the box and the plate say Crupiê; the rules keep "dealer"
    expect([w.print.box, w.house]).toEqual(['CRUPIÊ', 'Crupiê'])
    expect([w.bet('25'), w.bust(24), w.hands('20', '18'), w.hand(1), w.myBet('100', '10'), w.myBet('100', null), w.myTotal('18/8')])
      .toEqual(['Aposta 25', 'Estourou · 24', 'Mãos 20 e 18', 'Mão 1', 'Aposta 100 · mín. 10', 'Aposta 100', 'Você tem 18/8'])
    // the ladder's brass (spec §5.8)
    expect([w.push, w.doubled, w.plus('1.050'), w.both, w.streak(5), w.natural]).toEqual(['Empate', 'Dobrou!', '+1.050', 'As duas!', '5 seguidas', 'Blackjack'])
    expect(w.discarded('blackjack.drunk_dealer')).toBe('Dealer bêbado descartada')
    // what my pile dragged off the circle will do (spec §5.5)
    expect([w.drag.double, w.drag.split, w.drag.either]).toEqual(['Dobrar', 'Dividir', 'Dividir ou dobrar'])
  })

  it('has every word in English too, and none left as a key', async () => {
    for (const lng of ['pt-BR', 'en']) {
      await i18n.changeLanguage(lng)
      const w = makeWords(i18n.t.bind(i18n), format)
      const said = [w.print.natural, w.print.twoCards(19), w.print.noNatural(25), w.print.stands(17), w.print.drunkHits(18), w.print.drunkStands(15), w.print.box,
        w.house, w.bet('1'), w.bust(22), w.hands('1', '2'), w.hand(2), w.out, w.myBet('1', '10'), w.myBet('1', null), w.myTotal('1'), w.myOut,
        w.push, w.doubled, w.plus('50'), w.both, w.streak(3), w.discarded('blackjack.cursed_card'), w.drag.double, w.drag.split, w.drag.either,
        ...cardFaces(i18n.t.bind(i18n)).flatMap((f) => [f.name, ...f.desc])]
      for (const text of said) { expect(text, lng).not.toContain('blackjack.table'); expect(text.length).toBeGreaterThan(0) }
    }
    await i18n.changeLanguage('pt-BR')
    // the ten faces, in the atlas's order
    expect(cardFaces(i18n.t.bind(i18n)).map((f) => [f.id, f.figure, f.name])).toEqual([
      ['blackjack.moving_target', 'moving', 'Limite móvel'], ['blackjack.cursed_card', 'cursed', 'Amaldiçoada'],
      ['blackjack.drunk_dealer', 'drunk', 'Dealer bêbado'], ['blackjack.bust_insurance', 'insure', 'Seguro'],
      ['blackjack.gala_round', 'coupe', 'Rodada de gala'], ['blackjack.white_flag', 'flag', 'Bandeira branca'],
      ['blackjack.free_split', 'blade', 'Divisão livre'], ['blackjack.face_up', 'mirror', 'Carta virada'],
      ['blackjack.five_card_rule', 'fan', 'Regra dos cinco'], ['blackjack.joker', 'jester', 'Curinga'],
    ])
  })
})
