import { render, screen, within } from '@testing-library/react'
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

  it('names every owner of a card two seats chose, mine first, one name a line on the desktop felt', () => {
    const view = served('wild_preflop_mine') // me: seat 1 on QC; seat 2 on 5H, moved here onto QC
    const seats = view.seats.map((s) => (s.seat === 2 ? { ...s, wild: 'QC' } : s))
    render(<Board cards={view.board} wilds={seats} name={name} me={view.you!.seat} felt />)
    const slot = within(wild('dama de paus') as HTMLElement)
    expect(slot.getByText('seu curinga')).toBeInTheDocument()
    expect(slot.getByText('bia')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: '5 de copas, curinga' })).toBeNull()
  })

  it('keeps a phone card’s owners on one line, as wide as the free felt beside the card', () => {
    const view = served('wild_preflop_mine') // board QC 5H 2S; me: seat 1 on QC; seat 2 on 5H
    const { rerender } = render(<Board cards={view.board} wilds={view.seats.map((s) => (s.seat === 2 ? { ...s, wild: 'QC' } : s))} name={name} me={view.you!.seat} />)
    // Two owners, one line: its height fits above the pot whatever the names.
    const line = within(wild('dama de paus') as HTMLElement).getByText('seu curinga · bia')
    expect(line).toHaveClass('truncate')
    expect(line).toHaveClass('max-w-[5.5rem]') // no wild beside it: the line may spread over the free felt
    // Wilds side by side (QC and 5H): each line leans away from the other, over its own free side only.
    rerender(<Board cards={view.board} wilds={view.seats} name={name} me={view.you!.seat} />)
    const mine = within(wild('dama de paus') as HTMLElement).getByText('seu curinga')
    expect(mine).toHaveClass('max-w-[3.875rem]', 'right-0.5', 'text-right') // grows left, where no card has names
    const theirs = within(wild('5 de copas') as HTMLElement).getByText('bia')
    expect(theirs).toHaveClass('max-w-[3.875rem]', 'left-0.5', 'text-left') // grows right, over 2S
    // A wild between two wilds keeps to its own card's pitch (44 px).
    const three = view.seats.map((s) => (s.seat === 0 ? { ...s, wild: '2S' } : s))
    rerender(<Board cards={view.board} wilds={three} name={name} me={view.you!.seat} />)
    expect(within(wild('5 de copas') as HTMLElement).getByText('bia')).toHaveClass('max-w-11')
  })

  it('names every owner for a spectator', () => {
    const view = served('wild_on_the_flop', '0:play_card:poker.wild_card')
    render(<Board cards={view.board} wilds={view.seats} name={name} me={null} />)
    expect(wild('2 de ouros')).toHaveTextContent('bia')
    expect(wild('7 de espadas')).toHaveTextContent('ana')
  })
})
