import { describe, expect, it } from 'vitest'
import { i18n } from '../../i18n'
import { SCENARIOS } from './scene/harness'
import { pieceOn, squareLabel } from './squares'

const t = i18n.getFixedT('pt-BR')
const view = (name: keyof typeof SCENARIOS, i: number) => SCENARIOS[name].views[i]!

// Found in review (18/10/2026): the flat board named the Fog's squares "vazia" and said nothing of
// the terrain, a held piece or a burning one; the 3D table's squares read the scene mid-move.
describe('a square as it is said (both boards), from the view alone', () => {
  it('names the piece on it, or says it is empty', () => {
    expect(squareLabel(view('opening', 0), 'e1', t)).toBe('e1, rei branco')
    expect(squareLabel(view('opening', 0), 'e4', t)).toBe('e4, vazia')
    expect(pieceOn(view('opening', 0), 'd8')).toEqual({ kind: 'q', white: false })
  })

  it('says which squares the Fog hides (the other half), not "empty"', () => {
    const fogged = view('fog_drawn_white_sees', 3) // white in the Fog: black's half is hidden
    expect(squareLabel(fogged, 'e7', t)).toBe('e7, na Névoa')
    expect(squareLabel(fogged, 'e3', t)).toBe('e3, vazia') // my half stays in sight
  })

  it('names the terrain, the announced terrain, a held piece and a burning one', () => {
    expect(squareLabel(view('ice_holds_and_melts', 4), 'a4', t)).toBe('a4, torre branca, Gelo, presa no Gelo')
    expect(squareLabel(view('ice_holds_and_melts', 4), 'b5', t)).toBe('b5, vazia, Gelo')
    expect(squareLabel(view('lava_burns', 5), 'a4', t)).toBe('a4, torre branca, Lava, queimando')
    expect(squareLabel(view('ice_slide', 1), 'b5', t)).toBe('b5, vazia, Gelo anunciado')
  })

  it('marks the selected square and the possible moves', () => {
    expect(squareLabel(view('opening', 0), 'e2', t, 'selected')).toBe('e2, peão branco, selecionada')
    expect(squareLabel(view('opening', 0), 'e4', t, 'dest')).toBe('e4, vazia, lance possível')
  })
})
