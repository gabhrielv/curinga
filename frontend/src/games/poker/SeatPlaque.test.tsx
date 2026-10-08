import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { pokerSeat } from './fixtures'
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
