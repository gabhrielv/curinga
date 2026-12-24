import { describe, expect, it } from 'vitest'
import type { ChessPly } from '../../net/protocol'
import { san } from './notation'
import { openingFamily } from './openings'

const ply = (over: Partial<Extract<ChessPly, { hidden: false }>>): ChessPly => ({
  color: 'white', hidden: false, piece: 'p', from: 'e2', to: 'e4', lands: 'e4', capture: null, knocked: null, promotion: null,
  castle: null, hint: '', check: false, mate: false, fork: [], board: '', ...over,
})

describe('san', () => {
  it.each([
    [ply({}), 'e4', 'e4'],
    [ply({ piece: 'n', from: 'g1', to: 'f3', lands: 'f3' }), 'Cf3', 'Nf3'],
    [ply({ from: 'e4', to: 'd5', lands: 'd5', capture: 'p' }), 'exd5', 'exd5'],
    [ply({ piece: 'r', from: 'a1', to: 'a4', lands: 'a5', knocked: 'n' }), 'Txa5', 'Rxa5'],
    [ply({ piece: 'q', hint: 'd', to: 'h5', lands: 'h5', check: true }), 'Ddh5+', 'Qdh5+'],
    [ply({ piece: 'q', to: 'f7', lands: 'f7', capture: 'p', check: true, mate: true }), 'Dxf7#', 'Qxf7#'],
    [ply({ piece: 'k', castle: 'O-O' }), 'O-O', 'O-O'],
    [ply({ from: 'a7', to: 'a8', lands: 'a8', promotion: 'n' }), 'a8=C', 'a8=N'],
    [ply({ piece: 'k', from: 'e1', to: 'e2', lands: 'e2' }), 'Re2', 'Ke2'],
    // the pieces the chaos cards bring
    [ply({ from: 'a7', to: 'a8', lands: 'a8', promotion: 'z', check: true }), 'a8=Am+', 'a8=Am+'],
    [ply({ piece: 'c', from: 'a1', to: 'a5', lands: 'a5' }), 'Cha5', 'Ca5'],
    [ply({ piece: 'a', from: 'c1', to: 'f4', lands: 'f4', capture: 'n' }), 'Arxf4', 'Axf4'],
    [ply({ piece: 'b', from: 'c1', to: 'f4', lands: 'f4' }), 'Bf4', 'Bf4'],
  ])('%#: %s', (p, pt, en) => {
    expect(san(p, 'pt-BR')).toBe(pt)
    expect(san(p, 'en')).toBe(en)
  })

  it('writes a move the Fog hides as an ellipsis', () => {
    expect(san({ color: 'black', hidden: true }, 'pt-BR')).toBe('…')
  })
})

describe('openingFamily', () => {
  it('translates the family for Portuguese and keeps it for English', () => {
    expect(openingFamily('Sicilian Defense', 'pt-BR')).toBe('Defesa Siciliana')
    expect(openingFamily('Ruy Lopez', 'pt-BR')).toBe('Abertura Espanhola')
    expect(openingFamily('Sicilian Defense', 'en')).toBe('Sicilian Defense')
    expect(openingFamily('Some New Line', 'pt-BR')).toBe('Some New Line')
    expect(openingFamily(undefined, 'pt-BR')).toBe('')
  })
})
