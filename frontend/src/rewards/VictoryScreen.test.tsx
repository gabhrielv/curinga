import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../design/motion'
import { VictoryScreen } from './VictoryScreen'

const fx = vi.hoisted(() => ({ rain: 0, burst: 0 }))
vi.mock('../design/effects', () => ({ rainDrop: () => { fx.rain++ }, burstVictory: () => { fx.burst++ } }))

const result = { winners: [0], scores: { '0': 2340, '1': 1610, '2': 870 }, seats: ['ana_1', 'bia_2', 'Bot 3'], data: {} }

describe('VictoryScreen', () => {
  afterEach(() => {
    vi.useRealTimers()
    setUserReducedMotion(null)
  })

  it('crowns the winner, counts the total and lists the podium', () => {
    vi.useFakeTimers()
    render(<VictoryScreen result={result} me={0} names={result.seats} isHost onRematch={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: 'Vitória' })).toBeInTheDocument()
    expect(screen.getByTestId('victory-total')).toHaveTextContent(/^0$/)
    act(() => vi.advanceTimersByTime(4000))
    expect(screen.getByTestId('victory-total')).toHaveTextContent('2.340')
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['1. ana_1 2.340', '2. bia_2 1.610', '3. Bot 3 870'])
  })

  it('draws its crown, not a font glyph', () => {
    render(<VictoryScreen result={result} me={0} names={result.seats} isHost onRematch={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByTestId('victory-crown').tagName.toLowerCase()).toBe('svg')
    expect(screen.getByRole('dialog').textContent).not.toMatch(/♛/)
  })

  it('puts focus on its first button and lets the host rematch', async () => {
    const onRematch = vi.fn()
    render(<VictoryScreen result={result} me={0} names={result.seats} isHost onRematch={onRematch} onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Revanche' })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Revanche' }))
    expect(onRematch).toHaveBeenCalled()
  })

  it('closes with Escape or Continuar', async () => {
    const onClose = vi.fn()
    render(<VictoryScreen result={result} me={0} names={result.seats} isHost onRematch={vi.fn()} onClose={onClose} />)
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('keeps Tab inside the dialog', async () => {
    render(<VictoryScreen result={result} me={0} names={result.seats} isHost onRematch={vi.fn()} onClose={vi.fn()} />)
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Continuar' })).toHaveFocus()
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Revanche' })).toHaveFocus()
  })

  it('offers only Continuar to a non-host winner', () => {
    render(<VictoryScreen result={result} me={0} names={result.seats} isHost={false} onRematch={vi.fn()} onClose={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Revanche' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Continuar' })).toHaveFocus()
  })

  it('throws confetti over a table outside the kit (the 21)', () => {
    vi.useFakeTimers()
    fx.rain = fx.burst = 0
    render(<VictoryScreen result={result} me={0} names={result.seats} isHost onRematch={vi.fn()} onClose={vi.fn()} />)
    act(() => vi.advanceTimersByTime(4000))
    expect(fx.rain).toBeGreaterThan(0)
    expect(fx.burst).toBe(1)
  })

  it('after a table in the kit (poker) throws no confetti and lights no fire aura: the table rained its gold leaf', () => {
    vi.useFakeTimers()
    fx.rain = fx.burst = 0
    render(<VictoryScreen result={result} me={0} names={result.seats} isHost kit onRematch={vi.fn()} onClose={vi.fn()} />)
    act(() => vi.advanceTimersByTime(4000))
    expect(fx.rain).toBe(0)
    expect(fx.burst).toBe(0)
    expect(screen.queryByTestId('victory-aura')).toBeNull()
    expect(screen.getByTestId('victory-total')).toHaveTextContent('2.340')
  })

  it('shows the final total at once with reduced motion', () => {
    setUserReducedMotion(true)
    render(<VictoryScreen result={result} me={0} names={result.seats} isHost onRematch={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByTestId('victory-total')).toHaveTextContent('2.340')
  })
})
