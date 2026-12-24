import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FlatBoard } from './FlatBoard'
import type { ChessCardView } from '../../net/protocol'
import { CARD_SCENARIOS, SCENARIOS, type CardScenario } from './scene/harness'
import { tableView } from './tableView'

const ten = (name: CardScenario) => tableView(CARD_SCENARIOS[name].views.at(-1)!)
const cell = (square: string) => document.querySelector<HTMLElement>(`[data-square="${square}"]`)!

describe('the flat board', () => {
  // Found in review (18/10/2026): the Fog's stripes covered my own pieces in the other half.
  it("veils the Fog's half but keeps my pieces there in sight", () => {
    render(<FlatBoard view={tableView(SCENARIOS.fog_drawn_white_sees.views[4]!)} onMove={vi.fn()} />) // exd5 into the Fog
    expect(screen.getByRole('gridcell', { name: 'd5, peão branco' })).not.toHaveClass('fog')
    expect(screen.getByRole('gridcell', { name: 'e7, na Névoa' })).toHaveClass('fog')
    expect(screen.getByRole('gridcell', { name: 'e2, vazia' })).not.toHaveClass('fog')
  })

  it('marks a piece the Ice holds and a piece burning', () => {
    const { unmount } = render(<FlatBoard view={tableView(SCENARIOS.ice_holds_and_melts.views[4]!)} onMove={vi.fn()} />)
    expect(screen.getByRole('gridcell', { name: /^a4, torre branca/ })).toHaveClass('held')
    unmount()
    render(<FlatBoard view={tableView(SCENARIOS.lava_burns.views[5]!)} onMove={vi.fn()} />)
    expect(screen.getByRole('gridcell', { name: /^a4, torre branca/ })).toHaveClass('burning')
  })
})

describe('the ten cards on the flat board', () => {
  // the three new pieces came without a glyph: an empty square with a name (Task 9's review)
  it.each(Object.keys(CARD_SCENARIOS) as CardScenario[])('%s: every piece is drawn, and every mark of a card is there with its turns', (name) => {
    for (const v of CARD_SCENARIOS[name].views) {
      const view = tableView(v), { unmount } = render(<FlatBoard view={view} onMove={vi.fn()} />)
      for (const el of screen.getAllByRole('gridcell')) {
        const at = el.dataset.square!, ch = view.board[(8 - Number(at[1])) * 8 + 'abcdefgh'.indexOf(at[0]!)]!
        expect(el.querySelector('.piece')?.textContent ?? '', at).toMatch(ch === '.' ? /^$/ : /^[♚-♟]+$/)
      }
      for (const card of view.cards) for (const at of [...card.squares, ...card.pieces.map((p) => p.square)]) {
        expect(cell(at)).toHaveClass(card.live ? 'marked' : 'ann')
        if (card.live && card.turns) expect(cell(at).querySelector('.turns')).toHaveTextContent(/^\d$/)
      }
      unmount()
    }
  })

  it('draws a Chanceler, an Arcebispo and an Amazona as a knight with the top of the other piece', () => {
    const view = { ...ten('new_pieces'), board: 'caz'.padEnd(64, '.'), cards: [] }
    render(<FlatBoard view={view} onMove={vi.fn()} />)
    expect(['a8', 'b8', 'c8'].map((at) => cell(at).textContent)).toEqual(['♜♞', '♝♞', '♛♞'])
  })

  it('stands walls on their squares and crowns on the ranks where pawns promote', () => {
    const { unmount } = render(<FlatBoard view={ten('walls_two_turns')} onMove={vi.fn()} />)
    expect(cell('e4')).toHaveClass('wall')
    expect(cell('e3')).not.toHaveClass('wall')
    unmount()
    render(<FlatBoard view={ten('coronation_live')} onMove={vi.fn()} />)
    expect(document.querySelectorAll('.chess-flat .crowned')).toHaveLength(16)
    expect(cell('a6')).toHaveClass('crowned')
    expect(cell('a3')).toHaveClass('crowned')
  })

  it("takes a legendary's colours while it acts", () => {
    const { rerender } = render(<FlatBoard view={ten('haste_second')} onMove={vi.fn()} />)
    expect(screen.getByRole('grid').style.getPropertyValue('--sq-dark')).toMatch(/^color\(srgb-linear /)
    rerender(<FlatBoard view={ten('haste_over')} onMove={vi.fn()} />)
    expect(screen.getByRole('grid').style.getPropertyValue('--sq-dark')).toBe('')
  })

  // Found in review (24/12/2026): the mint light of any card's square hid the glow of a piece on the Lava.
  it('lights a piece that wears a card, not one that stands on its ground', () => {
    const { unmount } = render(<FlatBoard view={ten('shield_two')} onMove={vi.fn()} />)
    expect(cell('e5')).toHaveClass('worn')
    unmount()
    const burning = tableView(CARD_SCENARIOS.lava_burns.views.find((v) => v.burning.length)!), at = burning.burning[0]!
    render(<FlatBoard view={burning} onMove={vi.fn()} />)
    expect(cell(at)).toHaveClass('burning', 'lava', 'marked')
    expect(cell(at)).not.toHaveClass('worn')
  })

  it('counts the turns of the piece before those of the ground under it', () => {
    const v = ten('shield_two'), ground: ChessCardView = { id: 'chess.sand', owner: 0, upgraded: false, live: true, turns: 4, squares: ['e5'], pieces: [], marks: 0 }
    render(<FlatBoard view={{ ...v, cards: [ground, ...v.cards] }} onMove={vi.fn()} />)
    expect(cell('e5').querySelector('.turns')).toHaveTextContent('2')
  })

  it('shows a card nobody wrote a line about', () => {
    const areia: ChessCardView = { id: 'chess.sand', owner: 0, upgraded: false, live: true, turns: 1, squares: ['c4'], pieces: [], marks: 0 }
    render(<FlatBoard view={{ ...ten('haste_over'), cards: [areia] }} onMove={vi.fn()} />)
    expect(cell('c4')).toHaveClass('marked')
    expect(cell('c4')).toHaveTextContent('1')
  })
})
