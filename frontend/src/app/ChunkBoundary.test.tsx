import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChunkBoundary } from './ChunkBoundary'

const mode = vi.hoisted(() => ({ LOCAL: false }))
vi.mock('../local/flag', () => mode)
const reload = vi.hoisted(() => vi.fn())
vi.mock('./reload', () => ({ reload }))
beforeEach(() => {
  vi.restoreAllMocks()
  mode.LOCAL = false
  reload.mockClear()
  sessionStorage.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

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

// Its files change names with each version, and an open page asks for the old ones (spec 2026-12-25 §6).
describe('ChunkBoundary, with no server', () => {
  const broken = () => render(<ChunkBoundary fallback={<p>A mesa não carregou.</p>}><Broken /></ChunkBoundary>)

  it('brings the new version by itself, once, and then shows the way out', () => {
    mode.LOCAL = true
    broken()
    expect(reload).toHaveBeenCalledOnce()
    expect(screen.queryByText('A mesa não carregou.')).toBeNull()
    broken()
    expect(reload).toHaveBeenCalledOnce()
    expect(screen.getByText('A mesa não carregou.')).toBeInTheDocument()
  })

  it('does it again for another version, later on', () => {
    mode.LOCAL = true
    broken()
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_000)
    broken()
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('stays where it is with no connection: a reload would lose the page', () => {
    mode.LOCAL = true
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    broken()
    expect(reload).not.toHaveBeenCalled()
    expect(screen.getByText('A mesa não carregou.')).toBeInTheDocument()
  })

  it('on the server the person reloads', () => {
    broken()
    expect(reload).not.toHaveBeenCalled()
  })
})
