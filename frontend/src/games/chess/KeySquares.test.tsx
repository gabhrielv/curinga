import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { KeySquares, type KeySquare } from './KeySquares'
import { SCENARIOS } from './scene/harness'
import { tableView } from './tableView'

const ALL: KeySquare[] = Array.from({ length: 64 }, (_, i) => ({ f: i % 8, r: Math.floor(i / 8), x: 0, y: 0, w: 10, h: 10 }))

// Found in review (18/10/2026): the 3D table's squares were named from the scene at render time,
// while the move still played; with no clock nothing rendered again and the names stayed old.
describe("the 3D table's keyboard squares", () => {
  it('are named from the view, the moment it arrives', () => {
    const views = SCENARIOS.opening.views.map(tableView)
    const { rerender } = render(<KeySquares squares={ALL} view={views[0]!} selection={null} onTap={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'e2, peão branco' })).toBeInTheDocument()
    rerender(<KeySquares squares={ALL} view={views[1]!} selection={null} onTap={vi.fn()} />) // 1. e4
    expect(screen.getByRole('button', { name: 'e4, peão branco' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'e2, vazia' })).toBeInTheDocument()
  })

  it('turn with the board for black', () => {
    render(<KeySquares squares={ALL} view={tableView(SCENARIOS.as_black.views[0]!)} selection={null} onTap={vi.fn()} />)
    const king = screen.getByRole('button', { name: 'e8, rei preto' })
    expect(king).toHaveAttribute('data-f', '3')
    expect(king).toHaveAttribute('data-r', '0')
  })

  it('take one stop in the tab order (my king) and walk with the arrows; a tap goes to the table', async () => {
    const onTap = vi.fn()
    render(<KeySquares squares={ALL} view={tableView(SCENARIOS.opening.views[0]!)} selection={{ sq: '4:1', dests: new Set(['4:3']) }} onTap={onTap} />)
    const tabbable = screen.getAllByRole('button').filter((b) => b.tabIndex === 0)
    expect(tabbable.map((b) => b.getAttribute('aria-label'))).toEqual(['e1, rei branco'])
    expect(screen.getByRole('button', { name: 'e2, peão branco, selecionada' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'e4, vazia, lance possível' })).toBeInTheDocument()
    const user = userEvent.setup()
    tabbable[0]!.focus()
    await user.keyboard('{ArrowUp}{ArrowUp}{Enter}')
    expect(document.activeElement).toHaveAccessibleName('e3, vazia')
    expect(onTap).toHaveBeenCalledWith([4, 2])
  })
})
