import { describe, expect, it } from 'vitest'
import { i18n } from '../../i18n'
import type { ChessCardView } from '../../net/protocol'
import { CARD_SCENARIOS, SCENARIOS, type CardScenario } from './scene/harness'
import { cardMarks, pieceOn, squareLabel } from './squares'
import { tableView } from './tableView'

const t = i18n.getFixedT('pt-BR')
const view = (name: keyof typeof SCENARIOS, i: number) => tableView(SCENARIOS[name].views[i]!)
const ten = (name: CardScenario) => tableView(CARD_SCENARIOS[name].views.at(-1)!)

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
    expect(squareLabel(view('ice_holds_and_melts', 4), 'a4', t)).toMatch(/^a4, torre branca, Gelo por mais \d turnos?, presa no Gelo$/)
    expect(squareLabel(view('ice_holds_and_melts', 4), 'b5', t)).toMatch(/^b5, vazia, Gelo por mais \d turnos?$/)
    expect(squareLabel(view('lava_burns', 5), 'a4', t)).toMatch(/^a4, torre branca, Lava por mais \d turnos?, queimando$/)
    expect(squareLabel(view('ice_slide', 1), 'b5', t)).toBe('b5, vazia, Gelo no próximo turno')
  })

  it('marks the selected square and the possible moves', () => {
    expect(squareLabel(view('opening', 0), 'e2', t, 'selected')).toBe('e2, peão branco, selecionada')
    expect(squareLabel(view('opening', 0), 'e4', t, 'dest')).toBe('e4, vazia, lance possível')
  })
})

describe('what the ten cards leave on a square', () => {
  it('names the card, whether it acts already, and its turns', () => {
    expect(squareLabel(ten('walls_two_turns'), 'e4', t)).toBe('e4, vazia, Muralha por mais 2 turnos')
    expect(squareLabel(ten('lava_announced'), 'b5', t)).toBe('b5, vazia, Lava no próximo turno')
    expect(squareLabel(ten('shield_two'), 'e5', t)).toBe('e5, cavalo branco, Escudo por mais 2 turnos')
    expect(squareLabel(ten('swap_announced'), 'f8', t)).toMatch(/^f8, .+, Troca de papéis no próximo turno$/)
  })

  it('says what a changed piece goes back to, and where the pawns promote', () => {
    expect(squareLabel(ten('new_pieces'), 'c5', t)).toBe('c5, arcebispo preto, volta a ser bispo em 2 turnos')
    expect(squareLabel(ten('coronation_live'), 'b6', t)).toBe('b6, vazia, peão branco promove aqui')
    expect(squareLabel(ten('coronation_live'), 'b3', t)).toBe('b3, vazia, peão preto promove aqui')
    expect(squareLabel(ten('coronation_live'), 'b8', t)).not.toMatch(/promove/)
  })

  it('shows a card nobody wrote a line about', () => {
    const areia: ChessCardView = { id: 'chess.sand', owner: 0, upgraded: false, live: true, turns: 1, squares: ['c4'], pieces: [{ square: 'e1', back: null }], marks: 1 }
    const v = { ...ten('coronation_live'), cards: [areia] }
    expect(cardMarks(v, 'c4')).toEqual([{ id: 'chess.sand', on: 'ground', live: true, turns: 1, back: null }])
    expect(cardMarks(v, 'e1')).toEqual([{ id: 'chess.sand', on: 'piece', live: true, turns: 1, back: null }])
    expect(cardMarks(v, 'c5')).toEqual([])
  })
})
