import { describe, expect, it } from 'vitest'
import { fitSize, nameLines, wrapLines } from './face'

/** Ten px a letter at size 20: enough to test the arithmetic without a canvas. */
const measure = (text: string, size: number) => (text.length * size) / 2

describe('the painted card', () => {
  it('breaks the line between words and never loses one', () => {
    const lines = wrapLines('Dois lances; o 2º não captura nem dá xeque', 120, (s) => measure(s, 20))
    expect(lines.join(' ')).toBe('Dois lances; o 2º não captura nem dá xeque')
    for (const line of lines) expect(measure(line, 20)).toBeLessThanOrEqual(120)
  })

  it('keeps a word that is wider than the card on its own line', () => {
    expect(wrapLines('uma palavraenorme aqui', 60, (s) => measure(s, 20))).toEqual(['uma', 'palavraenorme', 'aqui'])
  })

  it('puts a long name on two lines and a short one on one', () => {
    expect(nameLines('Troca de papéis')).toEqual(['Troca', 'de papéis'])
    expect(nameLines('Metamorfose')).toEqual(['Metamorfose'])
  })

  it('shrinks a name until it fits', () => {
    expect(fitSize(['Lava'], 50, 200, measure)).toBe(50)
    const size = fitSize(['Metamorfose'], 50, 200, measure)
    expect(size).toBeLessThan(50)
    expect(measure('Metamorfose', size)).toBeLessThanOrEqual(200)
  })
})
