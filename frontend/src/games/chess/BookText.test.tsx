import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ChessAnalysis } from '../../net/protocol'
import { BookText } from './BookText'
import { CARD_SCENARIOS, SCENARIOS } from './scene/harness'

const book = () => screen.getByRole('region', { name: 'Caderno com as jogadas e os eventos de caos' })
const rows = () => within(book()).getAllByRole('row').slice(1).map((r) => r.textContent)

describe('the score book as text (the flat board, and screen readers on the 3D table)', () => {
  it('writes the moves in Portuguese notation, one row per full move, and the opening', () => {
    render(<BookText view={SCENARIOS.opening.views.at(-1)!} events={[]} analysis={null} verified={null} />)
    expect(rows()).toEqual(['1.e4e5', '2.Cf3Cc6'])
    expect(within(book()).getByText('Abertura do Cavalo do Rei')).toBeInTheDocument()
  })

  // Found in review (24/12/2026): it read "Abertura Abertura Barnes".
  it('says the opening by its own name, or that there is none yet', () => {
    const view = SCENARIOS.opening.views.at(-1)!
    const { rerender } = render(<BookText view={{ ...view, opening: { eco: 'A00', name: 'Barnes Opening', family: 'Barnes Opening' } }} events={[]} analysis={null} verified={null} />)
    expect(document.querySelector('.chess-bt-opening')).toHaveTextContent(/^Abertura Barnes$/)
    // the owner did not find the opening (26/12/2026): a name that does not say what it is gets the word before it
    rerender(<BookText view={{ ...view, opening: { eco: 'B20', name: 'Sicilian Defense', family: 'Sicilian Defense' } }} events={[]} analysis={null} verified={null} />)
    expect(document.querySelector('.chess-bt-opening')).toHaveTextContent(/^Abertura: Defesa Siciliana$/)
    rerender(<BookText view={{ ...view, opening: null }} events={[]} analysis={null} verified={null} />)
    expect(document.querySelector('.chess-bt-opening')).toHaveTextContent(/^Abertura —$/)
  })

  it('writes a move the Fog hides as "…" and the move once it lifts', () => {
    const views = CARD_SCENARIOS.fog_entered.views
    const { rerender } = render(<BookText view={views[3]!} events={[]} analysis={null} verified={null} />)
    expect(rows()).toEqual(['1.Ce5…'])
    rerender(<BookText view={views.at(-1)!} events={[]} analysis={null} verified={null} />)
    expect(rows()).toEqual(['1.Ce5h6', '2.Cxf7'])
  })

  it('lists the chaos with the move it came after, or says there was none', () => {
    const view = CARD_SCENARIOS.shield_two.views.at(-1)!
    const { rerender } = render(<BookText view={view} events={[{ text: 'Muralha', who: 'Mesa', after: 0 }, { text: 'Escudo', who: 'Pretas', after: 1 }]} analysis={null} verified={null} />)
    const items = within(book()).getAllByRole('listitem').map((li) => li.textContent)
    expect(items).toEqual(['Muralha Mesa · lance 1', 'Escudo Pretas · lance 2'])
    rerender(<BookText view={view} events={[]} analysis={null} verified={null} />)
    expect(within(book()).getByText('Nenhum evento ainda')).toBeInTheDocument()
  })

  it('after the end: the score and why, the seed check and the review (or that it is coming)', () => {
    const view = SCENARIOS.resign.views.at(-1)!
    const { rerender } = render(<BookText view={view} events={[]} analysis={null} verified={null} />)
    expect(within(book()).getByText('1-0')).toBeInTheDocument()
    expect(within(book()).getByText('o adversário abandonou')).toBeInTheDocument()
    expect(within(book()).getByText('analisando…')).toBeInTheDocument()
    const analysis: ChessAnalysis = { chances: [50, 20], marks: [null, '??'], moments: [{ kind: 'swing', ply: 0, color: 'white', piece: 'p', square: 'e4', before: 50, after: 20 }] }
    rerender(<BookText view={view} events={[]} analysis={analysis} verified />)
    expect(within(book()).getByText('✓ partida verificada')).toBeInTheDocument()
    expect(within(book()).queryByText('analisando…')).not.toBeInTheDocument()
    expect(within(book()).getByText('1. a partida virou (50% → 20%)')).toBeInTheDocument()
    rerender(<BookText view={view} events={[]} analysis={analysis} verified={false} />)
    expect(within(book()).getByText('✗ a seed NÃO confere')).toBeInTheDocument()
  })

  it('shows no result while the match is on', () => {
    render(<BookText view={SCENARIOS.opening.views.at(-1)!} events={[]} analysis={null} verified={null} />)
    expect(within(book()).queryByText('Análise')).not.toBeInTheDocument()
    expect(within(book()).queryByText(/^(1-0|0-1|½-½)$/)).not.toBeInTheDocument()
  })
})
