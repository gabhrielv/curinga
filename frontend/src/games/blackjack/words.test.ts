import { describe, expect, it } from 'vitest'
import { i18n } from '../../i18n'
import { HOUSE_RULES, printLines } from './scene/print'
import { cardFaces, makeWords } from './words'

const format = (n: number) => new Intl.NumberFormat('pt-BR').format(n)

describe("the 21 table's words", () => {
  it('prints the rules as the spec writes them, in Portuguese', async () => {
    await i18n.changeLanguage('pt-BR')
    const w = makeWords(i18n.t.bind(i18n), format)
    expect(printLines(21, 17, null, HOUSE_RULES, w.print).map((l) => l.text)).toEqual(['BLACKJACK PAGA 3 PARA 2', 'O DEALER PARA EM 17', ''])
    expect(printLines(19, 15, null, HOUSE_RULES, w.print)[0].text).toBe('19 EM DUAS PAGA 3 PARA 2')
    expect(printLines(25, 21, null, HOUSE_RULES, w.print)[0].text).toBe('ALVO 25 · SEM BLACKJACK')
    expect(printLines(21, 18, 'hit_to_18', HOUSE_RULES, w.print)[1].text).toBe('O DEALER PEDE ATÉ 18')
    expect(printLines(21, 15, 'stand_on_15', HOUSE_RULES, w.print)[1].text).toBe('O DEALER PARA NO 15')
    // the wave's rules on the third arc; the gala pays 3 to 1 on the first
    const r = (o: Partial<typeof HOUSE_RULES>) => ({ ...HOUSE_RULES, ...o })
    expect(printLines(21, 17, null, r({ gala: true }), w.print).map((l) => l.text)).toEqual(['BLACKJACK PAGA 3 PARA 1', 'O DEALER PARA EM 17', 'VITÓRIA PAGA 2 PARA 1'])
    expect(printLines(19, 15, null, r({ gala: true }), w.print)[0].text).toBe('19 EM DUAS PAGA 3 PARA 1')
    expect(printLines(21, 17, null, r({ surrender: true }), w.print)[2].text).toBe('RENDIÇÃO: METADE DE VOLTA')
    expect(printLines(21, 17, null, r({ freeSplit: true }), w.print)[2].text).toBe('DIVIDE QUAISQUER DUAS · ATÉ 4 MÃOS')
    expect(printLines(21, 17, null, r({ five: true }), w.print)[2].text).toBe('5 CARTAS SEM ESTOURAR VENCEM')
    expect(printLines(21, 17, null, r({ surrender: true, five: true }), w.print)[2].text).toBe('RENDIÇÃO · 5 CARTAS VENCEM')
    expect(printLines(21, 17, null, r({ gala: true, freeSplit: true }), w.print)[2].text).toBe('VITÓRIA 2 PARA 1 · DIVISÃO LIVRE')
    // the six cards in the cartouche and the pill: a name, a short line, and the pair for two at once
    const ev = (id: string) => [w.card(`blackjack.${id}`, {}), w.short(`blackjack.${id}`, {}), ...w.tiny(`blackjack.${id}`, {})]
    expect(ev('gala_round')).toEqual(['Rodada de gala', 'Toda vitória paga 2 para 1', 'Gala', 'vitória paga 2 para 1'])
    expect(ev('white_flag')).toEqual(['Bandeira branca', 'Render-se devolve meia aposta', 'Rendição', 'meia aposta de volta'])
    expect(ev('free_split')).toEqual(['Divisão livre', 'Divide quaisquer duas, até 4 mãos', 'Divisão livre', 'divide quaisquer duas'])
    expect(ev('face_up')).toEqual(['Carta virada', 'A carta escondida vem aberta', 'Carta virada', 'a carta do dealer aberta'])
    expect(ev('five_card_rule')).toEqual(['Regra dos cinco', '5 cartas sem estourar vencem', '5 cartas', '5 cartas vencem'])
    expect(ev('joker')).toEqual(['Curinga', 'A 1ª carta de cada um é um curinga', 'Curinga', 'a 1ª carta é curinga'])
    // a card played from a hand serves its owner only: Carta virada and Curinga say whom
    expect([w.short('blackjack.face_up', {}, 'me'), w.short('blackjack.face_up', {}, 'other')]).toEqual(['Só você vê a carta escondida', 'Um jogador vê a carta escondida'])
    expect([w.short('blackjack.joker', {}, 'me'), w.short('blackjack.joker', {}, 'other')]).toEqual(['A 1ª carta de quem jogou é um curinga', 'A 1ª carta de quem jogou é um curinga'])
    // the others keep one short line whoever played them
    expect(w.short('blackjack.gala_round', {}, 'other')).toBe('Toda vitória paga 2 para 1')
    // the box and the plate say Crupiê; the rules keep "dealer"
    expect([w.print.box, w.house]).toEqual(['CRUPIÊ', 'Crupiê'])
    expect([w.bet('25'), w.bust(24), w.hands(['20', '18']), w.hand(1), w.myBet('100', '10'), w.myBet('100', null), w.myTotal('18/8')])
      .toEqual(['Aposta 25', 'Estourou · 24', 'Mãos 20 e 18', 'Mão 1', 'Aposta 100 · mín. 10', 'Aposta 100', 'Você tem 18/8'])
    // the ladder's brass (spec §5.8)
    expect([w.push, w.doubled, w.plus('1.050'), w.both, w.streak(5), w.natural]).toEqual(['Empate', 'Dobrou!', '+1.050', 'As duas!', '5 seguidas', 'Blackjack'])
    // the Regra dos cinco: the brass, and the plate of a hand that stood on its fifth card
    expect([w.fiveStamp, w.five(19)]).toEqual(['5 cartas', '5 cartas · 19'])
    // the Divisão livre: a bot's three hands, my line with four, a bot's free split on its tag
    expect([w.hands(['20', '18', '17']), w.handOf(2, 4, '15'), w.act('freeSplit', '17')]).toEqual(['Mãos 20, 18 e 17', 'Mão 2 de 4 · 15', 'Divide livre'])
    expect(w.discarded('blackjack.drunk_dealer')).toBe('Dealer bêbado descartada')
    // what my pile dragged off the circle will do (spec §5.5)
    expect([w.drag.double, w.drag.split, w.drag.either]).toEqual(['Dobrar', 'Dividir', 'Dividir ou dobrar'])
  })

  it('has every word in English too, and none left as a key', async () => {
    for (const lng of ['pt-BR', 'en']) {
      await i18n.changeLanguage(lng)
      const w = makeWords(i18n.t.bind(i18n), format)
      const said = [w.print.natural, w.print.twoCards(19), w.print.noNatural(25), w.print.stands(17), w.print.drunkHits(18), w.print.drunkStands(15), w.print.box,
        w.print.naturalGala, w.print.twoCardsGala(19), ...Object.values(w.print.extra).flat(),
        ...['gala_round', 'white_flag', 'free_split', 'face_up', 'five_card_rule', 'joker'].map((id) => `blackjack.${id}`)
          .flatMap((e) => [w.card(e, {}), w.short(e, {}), w.short(e, {}, 'me'), w.short(e, {}, 'other'), ...w.tiny(e, {})]),
        // the own-turn rules' cartouche, plates and messages
        w.print.limit(19), w.round(3, 10), w.rulings(['Bia']), w.falls('11'), w.myFalls('11'),
        ...(['moving_target', 'cursed_card', 'drunk_dealer'] as const).flatMap((id) => [1, 2].flatMap((left) => w.ruling(`blackjack.${id}`, { target: 19, threshold: 18, variant: 'hit_to_18' }, left, 'Bia')).concat(w.rulingShort(`blackjack.${id}`, { target: 19, threshold: 18 }))),
        ...cardFaces(i18n.t.bind(i18n)).flatMap((f) => [w.playedBy('Bia', f.id), w.does(f.id, { target: 19, threshold: 18, variant: 'hit_to_18' }), w.newCard(f.id)]),
        w.house, w.bet('1'), w.bust(22), w.hands(['1', '2']), w.hand(2), w.out, w.myBet('1', '10'), w.myBet('1', null), w.myTotal('1'), w.myOut,
        w.push, w.doubled, w.plus('50'), w.both, w.streak(3), w.fiveStamp, w.five(19), w.discarded('blackjack.cursed_card'), w.drag.double, w.drag.split, w.drag.either,
        w.handOf(2, 3, '15'), w.act('freeSplit', ''), w.live({ kind: 'act', seat: 0, act: 'freeSplit', total: '' }),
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

  it('says the own-turn cards as the design does', async () => {
    await i18n.changeLanguage('pt-BR')
    const w = makeWords(i18n.t.bind(i18n), format)
    expect(printLines(19, 15, null, HOUSE_RULES, w.print, true).map((l) => l.text)).toEqual(['LIMITE 19 · SEM BLACKJACK', 'O DEALER PARA EM 15', ''])
    expect(w.ruling('blackjack.moving_target', { target: 19 }, 1, 'O Maníaco')).toEqual(['Limite 19', 'Para a mesa toda · O Maníaco'])
    expect(w.ruling('blackjack.drunk_dealer', { threshold: 15, variant: 'stand_on_15' }, 1, 'você')).toEqual(['Dealer bêbado', 'O dealer para no 15 · você'])
    expect(w.ruling('blackjack.cursed_card', {}, 2, 'Bia')).toEqual(['Carta amaldiçoada', 'Maldição · 2 rodadas · Bia'])
    expect(w.ruling('blackjack.cursed_card', {}, 1, 'Bia')[1]).toBe('Maldição · última rodada · Bia')
    expect([w.rulingShort('blackjack.drunk_dealer', { threshold: 18 }), w.rulingShort('blackjack.moving_target', { target: 25 })].join(' + ')).toBe('Bêbado 18 + Limite 25')
    expect(w.falls('11')).toBe('Blackjack cai · 11')
    expect(w.playedBy('Bia', 'blackjack.gala_round')).toBe('Bia joga Rodada de gala')
    expect(w.newCard('blackjack.joker')).toBe('Curinga: jogue na sua vez')
  })
})
