import { describe, expect, it } from 'vitest'
import { compose, pileBases } from './layout'
import { arcFit, circleMarks, HOUSE_RULES, NO_MARKS, type PrintLine, type PrintRules, type PrintWords, printLines } from './print'

const W: PrintWords = {
  natural: 'BLACKJACK PAGA 3 PARA 2',
  naturalGala: 'BLACKJACK PAGA 3 PARA 1',
  twoCards: (target) => `${target} EM DUAS PAGA 3 PARA 2`,
  twoCardsGala: (target) => `${target} EM DUAS PAGA 3 PARA 1`,
  noNatural: (target) => `ALVO ${target} · SEM BLACKJACK`,
  limit: (target) => `LIMITE ${target} · SEM BLACKJACK`,
  stands: (n) => `O DEALER PARA EM ${n}`,
  drunkHits: (n) => `O DEALER PEDE ATÉ ${n}`,
  drunkStands: (n) => `O DEALER PARA NO ${n}`,
  extra: {
    gala: ['VITÓRIA PAGA 2 PARA 1', 'VITÓRIA 2 PARA 1'],
    surrender: ['RENDIÇÃO: METADE DE VOLTA', 'RENDIÇÃO'],
    freeSplit: ['DIVIDE QUAISQUER DUAS · ATÉ 4 MÃOS', 'DIVISÃO LIVRE'],
    five: ['5 CARTAS SEM ESTOURAR VENCEM', '5 CARTAS VENCEM'],
  },
  box: 'CRUPIÊ',
}
const EMPTY: PrintLine = { text: '', ink: 'mint' }
const rules = (o: Partial<PrintRules>): PrintRules => ({ ...HOUSE_RULES, ...o })

describe("the felt's printed rule", () => {
  it('the house rule is gold, and the third arc is empty', () => {
    expect(printLines(21, 17, null, HOUSE_RULES, W)).toEqual([{ text: 'BLACKJACK PAGA 3 PARA 2', ink: 'gold' }, { text: 'O DEALER PARA EM 17', ink: 'gold' }, EMPTY])
  })

  it('a target of 19 prints both lines in mint', () => {
    expect(printLines(19, 15, null, HOUSE_RULES, W)).toEqual([{ text: '19 EM DUAS PAGA 3 PARA 2', ink: 'mint' }, { text: 'O DEALER PARA EM 15', ink: 'mint' }, EMPTY])
  })

  it('a target of 25 says there is no blackjack', () => {
    expect(printLines(25, 21, null, HOUSE_RULES, W)).toEqual([{ text: 'ALVO 25 · SEM BLACKJACK', ink: 'mint' }, { text: 'O DEALER PARA EM 21', ink: 'mint' }, EMPTY])
  })

  it('the drunk dealer who hits to 18 changes only the second line', () => {
    expect(printLines(21, 18, 'hit_to_18', HOUSE_RULES, W)).toEqual([{ text: 'BLACKJACK PAGA 3 PARA 2', ink: 'gold' }, { text: 'O DEALER PEDE ATÉ 18', ink: 'mint' }, EMPTY])
  })

  it('the drunk dealer who stands on 15 with a target of 19 has both lines mint', () => {
    expect(printLines(19, 15, 'stand_on_15', HOUSE_RULES, W)).toEqual([{ text: '19 EM DUAS PAGA 3 PARA 2', ink: 'mint' }, { text: 'O DEALER PARA NO 15', ink: 'mint' }, EMPTY])
  })

  it('the gala reprints the first arc in mint, 3 to 1, and takes the third', () => {
    const gala = rules({ gala: true })
    expect(printLines(21, 17, null, gala, W)).toEqual([{ text: 'BLACKJACK PAGA 3 PARA 1', ink: 'mint' }, { text: 'O DEALER PARA EM 17', ink: 'gold' }, { text: 'VITÓRIA PAGA 2 PARA 1', ink: 'mint' }])
    expect(printLines(19, 15, null, gala, W)[0]).toEqual({ text: '19 EM DUAS PAGA 3 PARA 1', ink: 'mint' })
    // at 25 there is no natural to pay more
    expect(printLines(25, 21, null, gala, W)[0]).toEqual({ text: 'ALVO 25 · SEM BLACKJACK', ink: 'mint' })
  })

  it('one rule takes its long line on the third arc', () => {
    expect(printLines(21, 17, null, rules({ surrender: true }), W)[2]).toEqual({ text: 'RENDIÇÃO: METADE DE VOLTA', ink: 'mint' })
    expect(printLines(21, 17, null, rules({ freeSplit: true }), W)[2]).toEqual({ text: 'DIVIDE QUAISQUER DUAS · ATÉ 4 MÃOS', ink: 'mint' })
    expect(printLines(21, 17, null, rules({ five: true }), W)[2]).toEqual({ text: '5 CARTAS SEM ESTOURAR VENCEM', ink: 'mint' })
    // the other two lines stay the house's
    expect(printLines(21, 17, null, rules({ five: true }), W).slice(0, 2).map((l) => l.ink)).toEqual(['gold', 'gold'])
  })

  it('two rules share the third arc, their short lines joined', () => {
    expect(printLines(21, 17, null, rules({ surrender: true, five: true }), W)[2]).toEqual({ text: 'RENDIÇÃO · 5 CARTAS VENCEM', ink: 'mint' })
    expect(printLines(21, 17, null, rules({ gala: true, freeSplit: true }), W)[2]).toEqual({ text: 'VITÓRIA 2 PARA 1 · DIVISÃO LIVRE', ink: 'mint' })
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

  it("the third arc's longest lines keep their size at 390 px", () => {
    const c = compose({ w: 390, h: 633 }, 6, 0)
    const measure = (_ch: string, size: number) => size * 0.62
    for (const text of ['DIVIDE QUAISQUER DUAS · ATÉ 4 MÃOS', 'VITÓRIA 2 PARA 1 · DIVISÃO LIVRE', 'RENDIÇÃO: METADE DE VOLTA']) {
      expect(arcFit(text, c.arcs[2], measure).size, text).toBe(c.arcs[2].size)
    }
  })
})

describe("my circle's printed marks", () => {
  const c = compose({ w: 390, h: 844 }, 6, 0), [mx, mz] = c.my.circle, mr = c.ring
  const rings = (ms: ReturnType<typeof circleMarks>) => ms.filter((m) => m.kind === 'ring')

  it("the house prints my circle's two gold rings and nothing else", () => {
    expect(circleMarks(c, HOUSE_RULES, NO_MARKS)).toEqual([
      { kind: 'ring', x: mx, z: mz, r: mr, w: 0.04, ink: 'gold' },
      { kind: 'ring', x: mx, z: mz, r: mr - 0.07, w: 0.014, ink: 'gold' },
    ])
  })

  it('the gala adds a mint ring round my circle', () => {
    expect(rings(circleMarks(c, rules({ gala: true }), NO_MARKS))[2]).toEqual({ kind: 'ring', x: mx, z: mz, r: mr + 0.09, w: 0.03, ink: 'mint' })
  })

  it('once I split, the gala rings the pile of the hand it was played for alone', () => {
    const at = (gala: number, freeSplit: boolean) => rings(circleMarks(c, rules({ gala: true, freeSplit }), { ...NO_MARKS, gala, hands: 2 }))[2]
    const [left, right] = pileBases(c, true)
    expect(at(0, false)).toEqual({ kind: 'ring', x: left![0], z: left![1], r: 0.3, w: 0.03, ink: 'mint' })
    expect(at(1, false)).toEqual({ kind: 'ring', x: right![0], z: right![1], r: 0.3, w: 0.03, ink: 'mint' })
    // a free split leaves the first pile on my circle and the others on the small ones
    expect(at(0, true)).toMatchObject({ x: mx, z: mz, r: 0.3 })
    expect(at(1, true)).toMatchObject({ x: c.mini[0]![0], z: c.mini[0]![1], r: c.miniR + 0.05 })
  })

  it("the free split's cut line, and a double mint ring per extra hand of mine", () => {
    const ms = circleMarks(c, rules({ freeSplit: true }), { ...NO_MARKS, extraHands: 2 })
    expect(ms.find((m) => m.kind === 'dash')).toEqual({ kind: 'dash', x0: mx, z0: mz - mr + 0.04, x1: mx, z1: mz + mr - 0.04, w: 0.025, on: 0.07, off: 0.06, ink: 'mint' })
    const minis = rings(ms).slice(2)
    expect(minis).toEqual([
      { kind: 'ring', x: c.mini[0]![0], z: c.mini[0]![1], r: c.miniR, w: 0.028, ink: 'mint' },
      { kind: 'ring', x: c.mini[0]![0], z: c.mini[0]![1], r: c.miniR - 0.05, w: 0.01, ink: 'mint' },
      { kind: 'ring', x: c.mini[1]![0], z: c.mini[1]![1], r: c.miniR, w: 0.028, ink: 'mint' },
      { kind: 'ring', x: c.mini[1]![0], z: c.mini[1]![1], r: c.miniR - 0.05, w: 0.01, ink: 'mint' },
    ])
    // without the event there are no extra circles, whatever the count says
    expect(circleMarks(c, HOUSE_RULES, { ...NO_MARKS, extraHands: 2 })).toHaveLength(2)
  })

  it("the five-card rule's five dots inside my ring's top, lit one per card", () => {
    const ms = circleMarks(c, rules({ five: true }), { ...NO_MARKS, extraHands: 0, fiveLit: 2 }).slice(2)
    expect(ms).toHaveLength(5)
    expect(ms.map((m) => m.kind)).toEqual(['dot', 'dot', 'ring', 'ring', 'ring'])
    ms.forEach((m, k) => {
      const a = Math.PI / 2 + (k - 2) * 0.34
      expect(m.kind === 'dash' ? null : [m.x, m.z], `dot ${k}`).toEqual([mx + Math.cos(a) * (mr - 0.17), mz + Math.sin(a) * (mr - 0.17)])
      expect(m.ink).toBe('mint')
    })
    // the middle dot on top of my circle, inside its inner ring
    const mid = ms[2]!
    expect(mid.kind === 'dash' ? 0 : mid.z).toBeGreaterThan(mz)
    expect(mr - 0.17 + 0.04).toBeLessThan(mr - 0.07)
    // lit ones are filled and larger than the rings of those to come
    expect(ms[0]).toMatchObject({ kind: 'dot', r: 0.04 })
    expect(ms[4]).toMatchObject({ kind: 'ring', r: 0.034, w: 0.012 })
  })
})
