import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Board } from './Board'
import { served } from './fixtures'

const NAMES = ['ana', 'A Rocha', 'bia']
const name = (seat: number) => NAMES[seat]!
/** A board card marked as a wild, with the words under it. */
const wild = (card: string) => screen.getByRole('img', { name: `${card}, curinga` }).closest('[data-board-card]')

describe('Board, each seat’s wild (server views)', () => {
  it('marks each seat’s wild with its owner and mine as "seu curinga"', () => {
    const view = served('wild_on_the_flop', '0:play_card:poker.wild_card') // me: seat 2 on 2D; seat 0 on 7S
    render(<Board cards={view.board} wilds={view.seats} name={name} me={view.you!.seat} />)
    expect(wild('2 de ouros')).toHaveTextContent('seu curinga')
    expect(wild('7 de espadas')).toHaveTextContent('ana')
    expect(wild('7 de espadas')).not.toHaveTextContent('seu curinga')
    expect(screen.getByRole('img', { name: 'ás de paus' })).toBeInTheDocument() // nobody's wild: no ring, no words
  })

  it('marks nothing while a preflop Coringa still waits for its card', () => {
    const view = served('wild_preflop_mine', '0:check') // the flop is out, seat 2 chooses first
    render(<Board cards={view.board} wilds={view.seats} name={name} me={view.you!.seat} />)
    expect(screen.getAllByRole('img', { name: /de / })).toHaveLength(3)
    expect(screen.queryByRole('img', { name: /curinga/ })).toBeNull()
  })

  it('names every owner of a card two seats chose, mine first', () => {
    const view = served('wild_preflop_mine') // me: seat 1 on QC; seat 2 on 5H, moved here onto QC
    const seats = view.seats.map((s) => (s.seat === 2 ? { ...s, wild: 'QC' } : s))
    render(<Board cards={view.board} wilds={seats} name={name} me={view.you!.seat} />)
    expect(wild('dama de paus')).toHaveTextContent(/seu curinga\s*bia$/)
    expect(screen.queryByRole('img', { name: '5 de copas, curinga' })).toBeNull()
  })

  it('names every owner for a spectator', () => {
    const view = served('wild_on_the_flop', '0:play_card:poker.wild_card')
    render(<Board cards={view.board} wilds={view.seats} name={name} me={null} />)
    expect(wild('2 de ouros')).toHaveTextContent('bia')
    expect(wild('7 de espadas')).toHaveTextContent('ana')
  })
})
