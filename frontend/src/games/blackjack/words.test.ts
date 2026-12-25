import { describe, expect, it } from 'vitest'
import { i18n } from '../../i18n'
import { printLines } from './scene/print'
import { cardFaces, makeWords } from './words'

const format = (n: number) => new Intl.NumberFormat('pt-BR').format(n)

describe("the 21 table's words", () => {
  it('prints the rules as the spec writes them, in Portuguese', async () => {
    await i18n.changeLanguage('pt-BR')
    const w = makeWords(i18n.t.bind(i18n), format)
    const lines = (target: number, threshold: number, drunk: 'hit_to_18' | 'stand_on_15' | null = null) => printLines(target, threshold, drunk, w.print).map((l) => l.text)
    expect(lines(21, 17)).toEqual(['BLACKJACK PAGA 3 PARA 2', 'O DEALER PARA EM 17'])
    expect(lines(19, 15)).toEqual(['LIMITE 19 · SEM BLACKJACK', 'O DEALER PARA EM 15'])
    expect(lines(25, 21)).toEqual(['LIMITE 25 · SEM BLACKJACK', 'O DEALER PARA EM 21'])
    expect(lines(21, 18, 'hit_to_18')[1]).toBe('O DEALER PEDE ATÉ 18')
    expect(lines(21, 15, 'stand_on_15')[1]).toBe('O DEALER PARA NO 15')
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
      const said = [w.print.natural, w.print.stands(17), w.print.drunkHits(18), w.print.drunkStands(15), w.print.box,
        // the cartouche, the plates and the messages of the cards played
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

  it("says a run's improved cards: the plus on their names, and what the improvement changes", async () => {
    for (const lng of ['pt-BR', 'en']) {
      await i18n.changeLanguage(lng)
      const w = makeWords(i18n.t.bind(i18n), format), p = { target: 22, threshold: 18, variant: 'hit_to_18' }
      for (const { id, name } of cardFaces(i18n.t.bind(i18n))) {
        const plus = `${id}+`, said = [w.plays(plus), w.playedBy('Bia', plus), w.newCard(plus), w.discarded(plus), w.draft(plus), w.live({ kind: 'stake', id: plus }), w.live({ kind: 'played', id: plus, seat: 0 })]
        for (const text of said.slice(0, 6)) expect(text, lng).toContain(`${name}+`)
        for (const text of [...said, w.does(plus, p), ...w.ruling(plus, p, 2, 'Bia'), w.rulingShort(plus, p)]) expect(text, lng).not.toMatch(/blackjack\.|undefined|\{\{/)
        // the limit it sets and the hand it gives up read the same; everything else does something more
        const same = ['blackjack.moving_target', 'blackjack.white_flag'].includes(id)
        expect(w.does(plus, p) === w.does(id, p), `${lng} ${id}`).toBe(same)
        // the cartouche's second line is one line on the phone
        expect(w.does(plus, p).length, w.does(plus, p)).toBeLessThanOrEqual(42)
      }
    }
    await i18n.changeLanguage('pt-BR')
    const w = makeWords(i18n.t.bind(i18n), format)
    expect(w.playedBy('Bia', 'blackjack.joker+')).toBe('Bia joga Curinga+')
    expect(w.live({ kind: 'played', id: 'blackjack.face_up+', seat: 1 })).toBe('#2 joga Carta virada+')
    // the drunk dealer's second round, the limit's number as it is
    expect(w.ruling('blackjack.drunk_dealer+', { threshold: 18, variant: 'hit_to_18' }, 2, 'você')).toEqual(['Dealer bêbado+', 'Pede até 18 · 2 rodadas · você'])
    expect(w.ruling('blackjack.drunk_dealer+', { threshold: 15, variant: 'stand_on_15' }, 1, 'você')).toEqual(['Dealer bêbado+', 'O dealer para no 15 · você'])
    expect(w.ruling('blackjack.moving_target+', { target: 22 }, 1, 'você')[0]).toBe('Limite 22')
    expect([w.insured(false), w.insured(true)]).toEqual(['Seguro: a carta voltou ao sapato', 'Seguro: ainda vale mais uma vez'])
    expect([w.bonus(null, 1050), w.bonus('Bia', 50)]).toEqual(['Marcada no dealer: +1.050 para você', 'Marcada no dealer: +50 para Bia'])
    expect(w.next('7D')).toBe('Próxima do sapato: 7 de ouros')
  })

  it('says the cards played as the design does', async () => {
    await i18n.changeLanguage('pt-BR')
    const w = makeWords(i18n.t.bind(i18n), format)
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
