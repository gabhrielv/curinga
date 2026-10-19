import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ChunkBoundary } from './ChunkBoundary'

function Broken(): never {
  throw new Error('Failed to fetch dynamically imported module')
}

// Found in review (18/10/2026): a chess table that failed to load took the room down to the
// router's error page, its stack trace on screen.
describe('ChunkBoundary', () => {
  it('shows a way out when what it holds fails to load', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      render(<ChunkBoundary fallback={<p>A mesa não carregou.</p>}><Broken /></ChunkBoundary>)
      expect(screen.getByText('A mesa não carregou.')).toBeInTheDocument()
    } finally { quiet.mockRestore() }
  })

  it('shows what it holds otherwise', () => {
    render(<ChunkBoundary fallback={<p>falhou</p>}><p>a mesa</p></ChunkBoundary>)
    expect(screen.getByText('a mesa')).toBeInTheDocument()
  })
})
