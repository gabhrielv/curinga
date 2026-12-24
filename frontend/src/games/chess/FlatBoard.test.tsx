import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FlatBoard } from './FlatBoard'
import type { ChessCardView } from '../../net/protocol'
import { CARD_SCENARIOS, type CardScenario } from './scene/harness'

const at = (name: CardScenario, i = -1) => CARD_SCENARIOS[name].views.at(i)!
const cell = (square: string) => document.querySelector<HTMLElement>(`[data-square="${square}"]`)!

describe('the flat board', () => {
  // Found in review (18/10/2026): the Fog's stripes covered my own pieces in the other half.
  it("veils the Fog's half but keeps my pieces there in sight", () => {
    render(<FlatBoard view={at('fog_entered', 3)} onMove={vi.fn()} />) // my knight went there before the Fog
    expect(screen.getByRole('gridcell', { name: 'e5, cavalo branco' })).not.toHaveClass('fog')
    expect(screen.getByRole('gridcell', { name: 'e7, na Névoa' })).toHaveClass('fog')
    expect(screen.getByRole('gridcell', { name: 'e2, vazia' })).not.toHaveClass('fog')
  })

  it('marks a piece the Ice holds and a piece burning', () => {
    const { unmount } = render(<FlatBoard view={at('ice_holds', 4)} onMove={vi.fn()} />)
    expect(screen.getByRole('gridcell', { name: /^d4, torre branca/ })).toHaveClass('held')
    unmount()
    render(<FlatBoard view={at('lava_burns', 4)} onMove={vi.fn()} />)
    expect(screen.getByRole('gridcell', { name: /^a4, torre branca/ })).toHaveClass('burning')
  })
})

describe('the chaos cards on the flat board', () => {
  // the three new pieces came without a glyph: an empty square with a name (Task 9's review)
  it.each(Object.keys(CARD_SCENARIOS) as CardScenario[])('%s: every piece is drawn, and every mark of a card is there with its turns', (name) => {
    for (const view of CARD_SCENARIOS[name].views) {
      const { unmount } = render(<FlatBoard view={view} onMove={vi.fn()} />)
      for (const el of screen.getAllByRole('gridcell')) {
        const sq = el.dataset.square!, ch = view.board[(8 - Number(sq[1])) * 8 + 'abcdefgh'.indexOf(sq[0]!)]!
        expect(el.querySelector('.piece')?.textContent ?? '', sq).toMatch(ch === '.' ? /^$/ : /^[♚-♟]+$/)
      }
      for (const card of view.cards) for (const sq of [...card.squares, ...card.pieces.map((p) => p.square)]) {
        expect(cell(sq)).toHaveClass(card.live ? 'marked' : 'ann')
        if (card.live && card.turns) expect(cell(sq).querySelector('.turns')).toHaveTextContent(/^\d$/)
      }
      unmount()
    }
  })

  it('draws a Chanceler, an Arcebispo and an Amazona as a knight with the top of the other piece', () => {
    const view = { ...at('new_pieces'), board: 'caz'.padEnd(64, '.'), cards: [] }
    render(<FlatBoard view={view} onMove={vi.fn()} />)
    expect(['a8', 'b8', 'c8'].map((sq) => cell(sq).textContent)).toEqual(['♜♞', '♝♞', '♛♞'])
  })

  it('stands walls on their squares and crowns on the ranks where pawns promote', () => {
    const { unmount } = render(<FlatBoard view={at('walls_two_turns')} onMove={vi.fn()} />)
    expect(cell('e4')).toHaveClass('wall')
    expect(cell('e3')).not.toHaveClass('wall')
    unmount()
    render(<FlatBoard view={at('coronation_live')} onMove={vi.fn()} />)
    expect(document.querySelectorAll('.chess-flat .crowned')).toHaveLength(16)
    expect(cell('a6')).toHaveClass('crowned')
    expect(cell('a3')).toHaveClass('crowned')
  })

  it("takes a legendary's colours while it acts", () => {
    const { rerender } = render(<FlatBoard view={at('haste_second')} onMove={vi.fn()} />)
    expect(screen.getByRole('grid').style.getPropertyValue('--sq-dark')).toMatch(/^color\(srgb-linear /)
    rerender(<FlatBoard view={at('haste_over')} onMove={vi.fn()} />)
    expect(screen.getByRole('grid').style.getPropertyValue('--sq-dark')).toBe('')
  })

  // Found in review (24/12/2026): the mint light of any card's square hid the glow of a piece on the Lava.
  it('lights a piece that wears a card, not one that stands on its ground', () => {
    const { unmount } = render(<FlatBoard view={at('shield_two')} onMove={vi.fn()} />)
    expect(cell('e5')).toHaveClass('worn')
    unmount()
    const burning = CARD_SCENARIOS.lava_burns.views.find((v) => v.burning.length)!, on = burning.burning[0]!
    render(<FlatBoard view={burning} onMove={vi.fn()} />)
    expect(cell(on)).toHaveClass('burning', 'lava', 'marked')
    expect(cell(on)).not.toHaveClass('worn')
  })

  it('counts the turns of the piece before those of the ground under it', () => {
    const v = at('shield_two'), ground: ChessCardView = { id: 'chess.sand', owner: 0, upgraded: false, live: true, turns: 4, squares: ['e5'], pieces: [], marks: 0 }
    render(<FlatBoard view={{ ...v, cards: [ground, ...v.cards] }} onMove={vi.fn()} />)
    expect(cell('e5').querySelector('.turns')).toHaveTextContent('2')
  })

  it('shows a card nobody wrote a line about', () => {
    const areia: ChessCardView = { id: 'chess.sand', owner: 0, upgraded: false, live: true, turns: 1, squares: ['c4'], pieces: [], marks: 0 }
    render(<FlatBoard view={{ ...at('haste_over'), cards: [areia] }} onMove={vi.fn()} />)
    expect(cell('c4')).toHaveClass('marked')
    expect(cell('c4')).toHaveTextContent('1')
  })
})
