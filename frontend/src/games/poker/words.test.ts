import { describe, expect, it } from 'vitest'
import { i18n } from '../../i18n'
import { makeWords } from './words'

const t = i18n.getFixedT('pt-BR')
const names = ['Ana', 'A Rocha', 'O Maníaco']
const words = makeWords(t, names, 1, (n) => new Intl.NumberFormat('pt-BR').format(n))

describe('the table\'s words', () => {
  it('says each action as its plate does, in brass', () => {
    expect(words.act('call', '60')).toBe('Paga 60')
    expect(words.act('bet', '40')).toBe('Aposta 40')
    expect(words.act('raise', '180')).toBe('Aumenta 180')
    expect([words.fold, words.timeOut, words.check, words.allIn]).toEqual(['Desiste', 'Tempo esgotado', 'Passa', 'All-in'])
    expect(words.wildOn('7D')).toBe('Curinga 7♦')
    expect(words.wildOn('TS')).toBe('Curinga 10♠')
    expect(words.plus('1.200')).toBe('+1.200')
    expect(words.hand('two_pair')).toBe('Dois pares')
    expect(words.card('poker.spy_card')).toBe('Carta espiã')
  })

  it('tells screen readers what happened, naming me as you', () => {
    expect(words.live({ kind: 'act', seat: 2, action: 'raise', amount: 180 })).toBe('O Maníaco: Aumentou para 180')
    expect(words.live({ kind: 'act', seat: 1, action: 'fold', amount: 0 })).toBe('A Rocha: Desistiu')
    expect(words.live({ kind: 'street', street: 'flop', cards: ['QD', '9H', '4C'] })).toBe('Flop: Q♦ 9♥ 4♣')
    expect(words.live({ kind: 'won', seats: [1], amount: 300, rank: 'pair' })).toBe('Você ganhou 300 com Par')
    expect(words.live({ kind: 'won', seats: [0, 2], amount: 145, rank: null })).toBe('Ana e O Maníaco ganharam 145')
    expect(words.live({ kind: 'chaos', card: 'poker.wild_card', by: 2 })).toBe('O Maníaco jogou Coringa')
    expect(words.live({ kind: 'chaos', card: 'poker.wild_card', by: 1 })).toBe('Você jogou Coringa')
    expect(words.live({ kind: 'spy', spy: 1, target: 2 })).toBe('Você espiou O Maníaco')
    expect(words.live({ kind: 'spy', spy: 2, target: 1 })).toBe('O Maníaco espiou você')
  })
})
