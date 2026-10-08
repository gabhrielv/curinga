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

/** Frame 2 settles round 1: the dealer busts with 26 and ana_1 has a blackjack. */
const replayWithOutcome = () => {
  const settled = frame(2)
  settled.view = { ...settled.view, last_round: {
    round: 1, deltas: [15, -10], dealer_total: 26, dealer_busted: true,
    dealer: { cards: ['KC', '7D', '9S'], total: 26, busted: true, natural: false },
    seats: [
      { seat: 0, bet: 10, delta: 15, hands: [{ cards: ['AS', 'KH'], bet: 10, total: 21, outcome: 'blackjack', cursed: false, delta: 15 }] },
      { seat: 1, bet: 10, delta: -10, hands: [{ cards: ['TS', '6H', 'KD'], bet: 10, total: 26, outcome: 'bust', cursed: false, delta: -10 }] },
    ],
  } } as never
  return new Response(JSON.stringify({ match_id: MATCH, seats: ['ana_1', 'Bot 2'], seed: '00'.repeat(16), commit: '0'.repeat(64),
    frames: [frame(1), settled] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

describe('ReplayPage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('verifies the commitment and steps through frames', async () => {
    renderReplay(replay('bdca6d37a12f4abe467a65a54058d2e6fd88b3400634c256081a0bed26a23319')) // SHA-256(16 zero bytes || MATCH)
    const status = await screen.findByRole('status')
    expect(status).toHaveTextContent('Baralho verificado')
    expect(status.className).not.toMatch(/chaos/) // mint and ultraviolet are for chaos only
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

  it('shows the outcome of the round a frame settles, without the reward layer', async () => {
    renderReplay(replayWithOutcome())
    await userEvent.click(await screen.findByRole('button', { name: 'Próximo' }))
    const outcome = screen.getByRole('region', { name: 'Resultado da rodada 1' })
    expect(outcome).toHaveTextContent('Dealer estourou com 26')
    expect(screen.getByText('Blackjack · +15')).toBeInTheDocument()
    expect(screen.getByText('Estourou · \u221210')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pular' })).toBeNull()
  })

  it('replays a poker match with every card, translated bots and each hand’s outcome', async () => {
    const { pokerSeat, pokerView } = await import('../games/poker/fixtures')
    const seats = [pokerSeat(0, { hole: ['AS', 'KH'] }), pokerSeat(1, { hole: ['QC', 'QD'] })]
    const view = pokerView({
      you: null, seats,
      last_hand: { hand: 11, board: ['KS', '7D', 'QH', '2C', '9S'], wild_index: null, inverted: false,
        shown: [{ seat: 1, cards: ['QC', 'QD'], rank: 'three_of_a_kind', best: [] }, { seat: 0, cards: ['AS', 'KH'], rank: 'pair', best: [] }],
        pots: [{ amount: 400, winners: [1], eligible: [0, 1], shares: [400] }], deltas: [-200, 200], eliminated: [] },
    })
    renderReplay(new Response(JSON.stringify({
      match_id: MATCH, game: 'poker', seats: ['ana_1', 'Bot 2'], bot_styles: [null, 'maniac'], seed: '00'.repeat(16),
      commit: '0'.repeat(64), frames: [{ seq: 0, actor: null, action: null, view }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    expect(await screen.findByRole('region', { name: 'Resultado da mão 11' })).toHaveTextContent('O Maníaco leva 400 com Trinca')
    expect(screen.getByRole('region', { name: 'O Maníaco' })).toBeInTheDocument()
    expect(screen.getAllByRole('img', { name: 'dama de paus' }).length).toBeGreaterThan(0)
  })
})
