import { describe, expect, it } from 'vitest'
import { compose } from './layout'
import { arcFit, type PrintWords, printLines } from './print'

const W: PrintWords = {
  natural: 'BLACKJACK PAGA 3 PARA 2',
  twoCards: (target) => `${target} EM DUAS PAGA 3 PARA 2`,
  noNatural: (target) => `ALVO ${target} · SEM BLACKJACK`,
  stands: (n) => `O DEALER PARA EM ${n}`,
  drunkHits: (n) => `O DEALER PEDE ATÉ ${n}`,
  drunkStands: (n) => `O DEALER PARA NO ${n}`,
  box: 'CRUPIÊ',
}

describe("the felt's printed rule", () => {
  it('the house rule is gold', () => {
    expect(printLines(21, 17, null, W)).toEqual([{ text: 'BLACKJACK PAGA 3 PARA 2', ink: 'gold' }, { text: 'O DEALER PARA EM 17', ink: 'gold' }])
  })

  it('a target of 19 prints both lines in mint', () => {
    expect(printLines(19, 15, null, W)).toEqual([{ text: '19 EM DUAS PAGA 3 PARA 2', ink: 'mint' }, { text: 'O DEALER PARA EM 15', ink: 'mint' }])
  })

  it('a target of 25 says there is no blackjack', () => {
    expect(printLines(25, 21, null, W)).toEqual([{ text: 'ALVO 25 · SEM BLACKJACK', ink: 'mint' }, { text: 'O DEALER PARA EM 21', ink: 'mint' }])
  })

  it('the drunk dealer who hits to 18 changes only the second line', () => {
    expect(printLines(21, 18, 'hit_to_18', W)).toEqual([{ text: 'BLACKJACK PAGA 3 PARA 2', ink: 'gold' }, { text: 'O DEALER PEDE ATÉ 18', ink: 'mint' }])
  })

  it('the drunk dealer who stands on 15 with a target of 19 has both lines mint', () => {
    expect(printLines(19, 15, 'stand_on_15', W)).toEqual([{ text: '19 EM DUAS PAGA 3 PARA 2', ink: 'mint' }, { text: 'O DEALER PARA NO 15', ink: 'mint' }])
  })

  it('the arc text shrinks to fit at 390 px', () => {
    const c = compose({ w: 390, h: 633 }, 6, 0)
    // letters as wide as 0.62 of their size, as Limelight's capitals about are
    const measure = (_ch: string, size: number) => size * 0.62
    const house = arcFit('BLACKJACK PAGA 3 PARA 2', c.arcs[0], measure)
    const long = arcFit('UMA REGRA BEM MAIS COMPRIDA QUE A DA CASA, DE LONGE', c.arcs[0], measure)
    expect(house.size).toBe(c.arcs[0].size)
    expect(long.size).toBeLessThan(c.arcs[0].size)
    // the longest rule spans no more than 0.95 rad: it never runs under the seats at the sides
    expect(long.span).toBeCloseTo(0.95, 6)
    const half = Math.sin(long.span / 2) * c.arcs[0].r
    expect(half * c.scale * 2).toBeLessThan(390 - 2 * 44)
    // one letter per place, left to right along the arc
    expect(long.letters).toHaveLength([...'UMA REGRA BEM MAIS COMPRIDA QUE A DA CASA, DE LONGE'].length)
    for (let i = 1; i < long.letters.length; i++) expect(long.letters[i]!.x).toBeGreaterThan(long.letters[i - 1]!.x)
  })
})
