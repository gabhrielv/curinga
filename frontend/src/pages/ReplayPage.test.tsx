import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReplayPage } from './ReplayPage'

const MATCH = '0b0f7a2e-1d3c-4e5f-8a9b-0c1d2e3f4a5b'

const frame = (round: number) => ({
  seq: round, actor: null, action: null,
  view: {
    game: 'blackjack', phase: 'betting', round, total_rounds: 10, target: 21, dealer_threshold: 17, min_bet: 10, max_bet: 500,
    dealer: { cards: [], hidden: 0, total: null }, seats: [], turn: null, events: { active: [], pending: [] },
    draft: { enabled: false, stake: null }, shoe_remaining: 312, last_round: null, you: null,
  },
})

function renderReplay(response: Response | (() => Response), path = `/replay/${MATCH}`) {
  const fetch = vi.fn(async () => (typeof response === 'function' ? response() : response))
  vi.stubGlobal('fetch', fetch)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="/replay/:id" element={<ReplayPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return fetch
}

const replay = (commit: string) => new Response(JSON.stringify({
  match_id: MATCH, seats: [], seed: '00'.repeat(16), commit, frames: [frame(1), frame(2)],
}), { status: 200, headers: { 'Content-Type': 'application/json' } })

describe('ReplayPage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('verifies the commitment and steps through frames', async () => {
    renderReplay(replay('bdca6d37a12f4abe467a65a54058d2e6fd88b3400634c256081a0bed26a23319')) // SHA-256(16 zero bytes || MATCH)
    expect(await screen.findByRole('status')).toHaveTextContent('Baralho verificado')
    expect(screen.getByText('Rodada 1/10')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Próximo' }))
    expect(screen.getByText('Rodada 2/10')).toBeInTheDocument()
  })

  it('flags a commitment that does not match', async () => {
    renderReplay(replay('0'.repeat(64)))
    expect(await screen.findByRole('status')).toHaveTextContent('NÃO confere')
  })

  it('refuses a malformed match id without asking the server', async () => {
    const fetch = renderReplay(replay('0'.repeat(64)), '/replay/..')
    expect(await screen.findByRole('heading', { name: 'Replay não encontrado' })).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('explains a replay that is not available yet', async () => {
    renderReplay(() => new Response(JSON.stringify({ error: { REPLAY_NOT_AVAILABLE: { message: 'x' } } }), {
      status: 409, headers: { 'Content-Type': 'application/json' },
    }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/termina/)
  })
})
