import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { pokerSeat, served } from './fixtures'
import { SeatPlaque } from './SeatPlaque'

describe('SeatPlaque, the turn', () => {
  it('drains a ring around the plate whose turn it is, red and trembling in the last five seconds', () => {
    const { container, rerender } = render(<SeatPlaque seat={pokerSeat(1)} name="A Rocha" isTurn deadline={Date.now() + 20_000} />)
    expect(container.querySelector('.turn-ring')).not.toHaveClass('late')
    expect(container.querySelector('button')).not.toHaveClass('seat-late')
    rerender(<SeatPlaque seat={pokerSeat(1)} name="A Rocha" isTurn deadline={Date.now() + 4_000} />)
    expect(container.querySelector('.turn-ring')).toHaveClass('late')
    expect(container.querySelector('button')).toHaveClass('seat-late')
    rerender(<SeatPlaque seat={pokerSeat(1)} name="A Rocha" isTurn={false} />)
    expect(container.querySelector('.turn-ring')).toBeNull()
  })

  it('starts a ring part drained when the turn began before the page did', () => {
    const { container } = render(<SeatPlaque seat={pokerSeat(1)} name="A Rocha" isTurn deadline={Date.now() + 10_000} />)
    const elapsed = Number.parseInt((container.querySelector('.turn-ring') as SVGElement).style.getPropertyValue('--elapsed'))
    expect(elapsed).toBeLessThanOrEqual(-19_000)
  })
})

describe('SeatPlaque, personal chaos (server views)', () => {
  it('shows three backs for cards 3 and the chaos card count', () => {
    const three = served('three_cards', '1:play_card:poker.three_cards').seats[1]!
    const { container, rerender } = render(<SeatPlaque seat={three} name="A Rocha" isTurn={false} />)
    expect(screen.getAllByRole('img', { name: 'carta virada para baixo' })).toHaveLength(3)
    // Fanned around the middle card, which stands straight.
    const tilts = [...container.querySelectorAll('[data-card-key]')].map((card) => card.parentElement!.className)
    expect(tilts[0]).toMatch(/-rotate-6/)
    expect(tilts[1]).not.toMatch(/rotate/)
    expect(tilts[2]).toMatch(/(^|\s)rotate-6/)
    // A real deal: one chaos card each at hand 3, two at hand 7.
    rerender(<SeatPlaque seat={served('chaos_hands', 4).seats[1]!} name="A Rocha" isTurn={false} />)
    expect(screen.getByRole('img', { name: '1 carta de caos' })).toBeInTheDocument()
    rerender(<SeatPlaque seat={served('chaos_hands').seats[1]!} name="A Rocha" isTurn={false} />)
    expect(screen.getByRole('img', { name: '2 cartas de caos' })).toBeInTheDocument()
    rerender(<SeatPlaque seat={served('chaos_hands', 0).seats[1]!} name="A Rocha" isTurn={false} />)
    expect(screen.queryByRole('img', { name: /cartas? de caos/ })).toBeNull()
  })

  it('says a seat choosing its Coringa’s card is choosing', () => {
    const view = served('wild_preflop_bot', '0:check') // the flop is out; seat 2 chooses first
    const { rerender } = render(<SeatPlaque seat={view.seats[2]!} name="bia" isTurn />)
    expect(screen.getByRole('region', { name: 'bia' })).toHaveTextContent('escolhendo')
    rerender(<SeatPlaque seat={view.seats[1]!} name="A Rocha" isTurn={false} />)
    expect(screen.getByRole('region', { name: 'A Rocha' })).not.toHaveTextContent('escolhendo')
  })
})
