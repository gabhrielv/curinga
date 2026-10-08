import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TableCard } from './TableCard'

describe('TableCard', () => {
  it('announces only the face that is up, and keeps both faces for the motion layer', () => {
    const { container } = render(<><TableCard motionKey="board-0" card="AS" size="felt" /><TableCard motionKey="seat-1-0" card={null} size="sm" /></>)
    expect(screen.getAllByRole('img')).toHaveLength(2)
    expect(screen.getByRole('img', { name: 'ás de espadas' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'carta virada para baixo' })).toBeInTheDocument()
    const [up, down] = container.querySelectorAll('[data-card-key]')
    expect(up).toHaveAttribute('data-face', 'AS')
    expect(up).toHaveAttribute('data-card', 'AS')
    expect(up!.querySelector('.tc-back')).toHaveAttribute('aria-hidden', 'true')
    expect(down).toHaveClass('tc-down')
    expect(down).toHaveAttribute('data-face', 'back')
    expect(down).not.toHaveAttribute('data-card')
  })

  it('names the wild card', () => {
    render(<TableCard motionKey="board-1" card="7D" size="felt" wild />)
    expect(screen.getByRole('img', { name: '7 de ouros, curinga' })).toBeInTheDocument()
  })
})
