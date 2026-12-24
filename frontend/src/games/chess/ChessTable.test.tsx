import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ActionPayload, ChessView } from '../../net/protocol'
import { useRewardStore } from '../../rewards/store'
import { ChessTable, type ChessTableProps } from './ChessTable'
import { ChessScene } from './scene/Scene'
import { TableController } from './scene/sync'
import { SCENARIOS } from './scene/harness'
import { tableView } from './tableView'

afterEach(() => useRewardStore.getState().reset())

const first = (name: keyof typeof SCENARIOS) => SCENARIOS[name].views[0]!
const last = (name: keyof typeof SCENARIOS) => SCENARIOS[name].views.at(-1)!

function table(view: ChessView, props: Partial<ChessTableProps> = {}) {
  const sent: ActionPayload[] = []
  const ui = (v: ChessView, p: Partial<ChessTableProps>) => (
    <StrictMode>
      <ChessTable view={v} names={['Ana', 'Bia']} botLevel="club" onAction={(a) => sent.push(a)} {...p} />
    </StrictMode>
  )
  const utils = render(ui(view, props))
  /** The same table, a new view or new props (what it sends still lands in `sent`). */
  const again = (v: ChessView, p: Partial<ChessTableProps> = {}) => utils.rerender(ui(v, { ...props, ...p }))
  return { ...utils, sent, again }
}

describe('ChessTable without WebGL', () => {
  // Bug found while playing (18/10/2026): the first mount's progress kept "Preparando a mesa" up.
  it('falls back to the flat board, and the loading veil goes', async () => {
    table(first('opening'))
    await waitFor(() => expect(screen.queryByText('Preparando a mesa')).not.toBeInTheDocument())
    expect(screen.getByRole('grid', { name: /^Casas do tabuleiro/ })).toBeInTheDocument()
  })

  it('names both sides and whose turn it is', async () => {
    table(first('opening'))
    expect(await screen.findByText('Bot Clube')).toBeInTheDocument()
    expect(screen.getByText('Sua vez')).toBeInTheDocument()
    expect(screen.getByText('Você')).toBeInTheDocument()
    expect(screen.getByText('Xadrez puro')).toBeInTheDocument() // the chaos is off
  })

  it('plays a move on the flat board', async () => {
    const { sent } = table(first('opening'))
    const user = userEvent.setup()
    await user.click(await screen.findByRole('gridcell', { name: 'e2, peão branco' }))
    expect(screen.getByRole('gridcell', { name: 'e2, peão branco, selecionada' })).toBeInTheDocument()
    await user.click(screen.getByRole('gridcell', { name: 'e4, vazia, lance possível' }))
    expect(sent).toEqual([{ kind: 'move', from: 'e2', to: 'e4' }])
  })

  it('asks which piece a pawn becomes, with the same sheet', async () => {
    const { sent } = table(first('promotion_knight'))
    const user = userEvent.setup()
    await user.click(await screen.findByRole('gridcell', { name: 'a7, peão branco' }))
    await user.click(screen.getByRole('gridcell', { name: 'a8, vazia, lance possível' }))
    expect(screen.getByRole('dialog', { name: 'Promover o peão a' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Cavalo/ }))
    expect(sent).toEqual([{ kind: 'move', from: 'a7', to: 'a8', promotion: 'n' }])
  })

  it('resigns only on the second tap', async () => {
    const { sent } = table(first('opening'))
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Abandonar' }))
    expect(sent).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Abandonar' }))
    expect(sent).toEqual([{ kind: 'resign' }])
  })

  it('takes a move back against the AI', async () => {
    const { sent } = table(SCENARIOS.takeback.views[2]!) // white to move after e4 e5
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Voltar lance' }))
    expect(sent).toEqual([{ kind: 'takeback' }])
  })

  it('offers and accepts a draw between two people', async () => {
    const views = SCENARIOS.draw_agreement.views // white to move; e4; black offers; white accepts
    const offer = table(views[0]!, { botLevel: null })
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Propor empate' }))
    offer.unmount()
    // the offer is black's; white (seat 0) sees "Aceitar empate" after it
    const accept = table(views[2]!, { botLevel: null })
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Aceitar empate' }))
    expect(offer.sent).toEqual([{ kind: 'offer_draw' }])
    expect(accept.sent).toEqual([{ kind: 'accept_draw' }])
  })

  it('plays a chaos card on my turn', async () => {
    const view = first('card_by_white')
    const { sent } = table(view)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Jogar a carta Gelo' }))
    expect(sent).toEqual([{ kind: 'play_card', index: 0 }])
  })

  it('says why a card cannot be played now', async () => {
    const user = userEvent.setup()
    const theirTurn = table(SCENARIOS.card_by_black.views[1]!) // black to move: my card waits for my turn
    await user.click(await screen.findByRole('button', { name: 'Jogar a carta Gelo' }))
    expect(theirTurn.sent).toEqual([])
    expect(screen.getByText('A carta entra na sua vez, antes do lance')).toBeInTheDocument()
    theirTurn.unmount()
    const announced = table(SCENARIOS.card_by_black.views[3]!) // my turn, black's card announced
    await user.click(await screen.findByRole('button', { name: 'Jogar a carta Gelo' }))
    expect(announced.sent).toEqual([])
    expect(screen.getByText('A carta entra com o tabuleiro sem Lava, sem Gelo e sem anúncio')).toBeInTheDocument()
  })

  it('shows the other side\'s cards as backs only, and tells me of a new card', async () => {
    const views = SCENARIOS.deal.views
    const { rerender } = table(views[0]!)
    expect(await screen.findByRole('img', { name: '1 carta na mão' })).toBeInTheDocument()
    rerender(<StrictMode><ChessTable view={views.at(-1)!} names={['Ana', 'Bia']} botLevel={null} /></StrictMode>)
    expect(await screen.findByRole('img', { name: '2 cartas na mão' })).toBeInTheDocument()
    expect(screen.getByText(/^Nova carta na mão: /)).toBeInTheDocument()
  })

  it('after the end offers the rematch and the way back to the room', async () => {
    const rematch = vi.fn(), lobby = vi.fn()
    table(last('resign'), { onRematch: rematch, onLobby: lobby })
    const user = userEvent.setup()
    expect(await screen.findByText('Vitória')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Revanche' }))
    await user.click(screen.getByRole('button', { name: 'Voltar à sala' }))
    expect(rematch).toHaveBeenCalledOnce()
    expect(lobby).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: 'Abandonar' })).not.toBeInTheDocument()
  })

  it('names the announced chaos in the cartouche', async () => {
    table(SCENARIOS.ice_slide.views[1]!) // the Ice is announced
    expect(await screen.findByText('Gelo')).toBeInTheDocument()
    expect(screen.getByText('Sem caos ativo')).toBeInTheDocument()
  })

  it('never holds the victory screen without a scene to play (the flat board)', async () => {
    const views = SCENARIOS.resign.views
    const { again } = table(views.at(-2)!)
    await act(async () => { await Promise.resolve() })
    again(views.at(-1)!)
    expect(useRewardStore.getState().busy).toBe(false)
  })

  // Bugs found while testing (18/10/2026): the flat board had no score book, its clocks stood at
  // 0:00,0, and it marked neither the last move nor the check (spec F3 §8.1: the same data).
  it('writes the score book next to the flat board, with the chaos it saw', async () => {
    const views = SCENARIOS.card_by_white.views // card, Nf3 Nf6 (the Ice opens at the boundary), Nc3
    const { rerender } = table(views[0]!)
    for (const v of views.slice(1)) rerender(<StrictMode><ChessTable view={v} names={['Ana', 'Bia']} botLevel="club" /></StrictMode>)
    const book = await screen.findByRole('region', { name: 'Caderno com as jogadas e os eventos de caos' })
    expect(within(book).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['1.Cf3Cf6', '2.Cc3'])
    expect(within(book).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Carta: Gelo lance 1', 'Gelo formou lance 1'])
  })

  it('runs the clock of the side to move without WebGL', async () => {
    const view = SCENARIOS.time.views[1]! // black (Bia) to move, 60 s
    table(view, { botLevel: null, deadlines: { 1: Date.now() + 42_500 } })
    await waitFor(() => expect(screen.getAllByText(/^0:4[12]$/).length).toBeGreaterThan(0))
    expect(screen.getAllByText('1:05').length).toBeGreaterThan(0) // white's 65 s stand still
  })

  it('marks the last move and the king in check on the flat board', async () => {
    table(last('check')) // 3. Qh5+
    expect(await screen.findByRole('gridcell', { name: 'h5, dama branca' })).toHaveAttribute('data-last')
    expect(screen.getByRole('gridcell', { name: 'd1, vazia' })).toHaveAttribute('data-last')
    expect(screen.getByRole('gridcell', { name: 'e8, rei preto' })).toHaveAttribute('data-check')
  })

  it('on the phone, "Jogadas" opens the same book in full screen', async () => {
    const original = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: true, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {},
      addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
    try {
      table(last('opening'))
      await userEvent.setup().click(await screen.findByRole('button', { name: 'Jogadas' }))
      const sheet = screen.getByRole('dialog', { name: 'Caderno com as jogadas e os eventos de caos' })
      expect(within(sheet).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['1.e4e5', '2.Cf3Cc6'])
    } finally { window.matchMedia = original }
  })

  // Found while reviewing (18/10/2026): when the GPU drops the WebGL context (a phone that puts the
  // tab away, a driver reset), the 3D table went black and stood still while the match went on.
  it('falls back to the flat board when the GPU drops the 3D table mid-match', async () => {
    const start = vi.spyOn(ChessScene.prototype, 'start').mockResolvedValue()
    const apply = vi.spyOn(TableController.prototype, 'apply').mockImplementation(() => {})
    try {
      const { container } = table(first('opening'))
      await waitFor(() => expect(screen.queryByText('Preparando a mesa')).not.toBeInTheDocument())
      expect(screen.queryByRole('grid', { name: /^Casas do tabuleiro/ })).not.toBeInTheDocument() // the 3D table is up
      act(() => { container.querySelector('.chess-stage > canvas')!.dispatchEvent(new Event('webglcontextlost')) })
      expect(await screen.findByRole('grid', { name: /^Casas do tabuleiro/ })).toBeInTheDocument()
    } finally { start.mockRestore(); apply.mockRestore() }
  })

  // Found in review (18/10/2026): a move the server refused left the table waiting for an answer
  // that never came; no piece would lift again.
  it('frees the table to play again when the server refuses my move', async () => {
    const start = vi.spyOn(ChessScene.prototype, 'start').mockResolvedValue()
    const apply = vi.spyOn(TableController.prototype, 'apply').mockImplementation(() => {})
    const release = vi.spyOn(TableController.prototype, 'release')
    try {
      const view = first('opening')
      const { rerender } = table(view)
      await waitFor(() => expect(screen.queryByText('Preparando a mesa')).not.toBeInTheDocument())
      rerender(<StrictMode><ChessTable view={view} names={['Ana', 'Bia']} botLevel="club" refused={{ code: 'STALE_ACTION', message: '' }} /></StrictMode>)
      expect(release).toHaveBeenCalled()
    } finally { start.mockRestore(); apply.mockRestore(); release.mockRestore() }
  })

  it('runs no clock in a pause (flat board)', async () => {
    const view = SCENARIOS.time.views[1]! // black (Bia) to move
    const now = Date.now()
    table(view, { botLevel: null, deadlines: { 1: now + 42_500 }, pausedAt: now })
    await waitFor(() => expect(screen.getAllByText('0:42').length).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 1200))
    expect(screen.getAllByText('0:42').length).toBeGreaterThan(0)
  })
})

/** The 3D table, its scene started without WebGL (the renderer and the bake stubbed). */
function with3d(test: (spies: { apply: ReturnType<typeof vi.spyOn>; release: ReturnType<typeof vi.spyOn> }) => Promise<void>) {
  return async () => {
    const start = vi.spyOn(ChessScene.prototype, 'start').mockResolvedValue()
    const apply = vi.spyOn(TableController.prototype, 'apply').mockImplementation(() => {})
    const release = vi.spyOn(TableController.prototype, 'release')
    try { await test({ apply, release }) } finally { start.mockRestore(); apply.mockRestore(); release.mockRestore() }
  }
}
const up = () => waitFor(() => expect(screen.queryByText('Preparando a mesa')).not.toBeInTheDocument())

// Found in review (18/10/2026), the table component
describe('ChessTable, found in review', () => {
  it('tells the controller the first view once', with3d(async ({ apply }) => {
    table(first('opening'))
    await up()
    const told = () => (apply.mock.calls as unknown[][]).filter(([v]) => v === tableView(first('opening')))
    await waitFor(() => expect(told()).not.toHaveLength(0)) // the veil lifts a moment before the view is told
    expect(told()).toHaveLength(1)
  }))

  it('never holds the victory screen for an end that arrives while the pieces bake', async () => {
    const start = vi.spyOn(ChessScene.prototype, 'start').mockReturnValue(new Promise(() => {})) // never done
    try {
      const views = SCENARIOS.resign.views
      const { again } = table(views.at(-2)!)
      again(views.at(-1)!)
      expect(useRewardStore.getState().busy).toBe(false)
    } finally { start.mockRestore() }
  })

  it('lets the victory screen show when the GPU drops the table during the end', with3d(async () => {
    const views = SCENARIOS.resign.views
    const { again, container } = table(views.at(-2)!)
    await up()
    again(views.at(-1)!)
    expect(useRewardStore.getState().busy).toBe(true) // held for the scene of the end
    act(() => { container.querySelector('.chess-stage > canvas')!.dispatchEvent(new Event('webglcontextlost')) })
    expect(useRewardStore.getState().busy).toBe(false)
  }))

  it('lets the scene go when it cannot start (the flat board takes over)', async () => {
    const start = vi.spyOn(ChessScene.prototype, 'start').mockRejectedValue(new Error('webgl2'))
    const dispose = vi.spyOn(ChessScene.prototype, 'dispose')
    try {
      table(first('opening'))
      expect(await screen.findByRole('grid', { name: /^Casas do tabuleiro/ })).toBeInTheDocument()
      const live = start.mock.contexts.at(-1) // StrictMode's second mount: the scene still in use
      expect(dispose.mock.contexts).toContain(live)
    } finally { start.mockRestore(); dispose.mockRestore() }
  })

  it('says why the server refused my move, and frees the table', with3d(async ({ release }) => {
    const { again } = table(first('opening'))
    await up()
    again(first('opening'), { refused: { code: 'STALE_ACTION', message: '' } })
    expect(release).toHaveBeenCalled()
    expect(screen.getByText('A mesa mudou antes da sua jogada chegar.')).toBeInTheDocument()
  }))

  it('says it is reconnecting, over the table', async () => {
    table(first('opening'), { reconnecting: true })
    expect(await screen.findByText('Reconectando…')).toBeInTheDocument()
  })

  it('nothing on the table answers while it is paused (flat board)', async () => {
    const { sent, container } = table(first('opening'), { pausedAt: Date.now() })
    const user = userEvent.setup()
    await user.click(await screen.findByRole('gridcell', { name: 'e2, peão branco' }))
    expect(screen.queryByRole('gridcell', { name: /selecionada/ })).toBeNull()
    expect(sent).toEqual([])
    expect(container.querySelector('.chess-play')).toHaveAttribute('inert')
  })

  it('waits for the server after a move on the flat board', async () => {
    const views = SCENARIOS.opening.views
    const { sent, again } = table(views[0]!)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('gridcell', { name: 'e2, peão branco' }))
    await user.click(screen.getByRole('gridcell', { name: 'e4, vazia, lance possível' }))
    await user.click(screen.getByRole('gridcell', { name: 'd2, peão branco' }))
    expect(screen.queryByRole('gridcell', { name: /selecionada/ })).toBeNull() // nothing lifts meanwhile
    again(views[2]!) // e4 e5: my turn again
    await user.click(screen.getByRole('gridcell', { name: 'd2, peão branco' }))
    expect(screen.getByRole('gridcell', { name: 'd2, peão branco, selecionada' })).toBeInTheDocument()
    expect(sent).toEqual([{ kind: 'move', from: 'e2', to: 'e4' }])
  })

  it('sends no promotion picked after the table moved on (flat board)', async () => {
    const views = SCENARIOS.promotion_knight.views
    const { sent, again } = table(views[0]!)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('gridcell', { name: 'a7, peão branco' }))
    await user.click(screen.getByRole('gridcell', { name: 'a8, vazia, lance possível' }))
    again(views[0]!, { pausedAt: Date.now() }) // the table pauses with the sheet open
    await user.click(screen.getByRole('button', { name: /Cavalo/ }))
    expect(sent).toEqual([])
  })

  it('a refused move frees the flat board to play again', async () => {
    const { again } = table(first('opening'))
    const user = userEvent.setup()
    await user.click(await screen.findByRole('gridcell', { name: 'e2, peão branco' }))
    await user.click(screen.getByRole('gridcell', { name: 'e4, vazia, lance possível' }))
    again(first('opening'), { refused: { code: 'STALE_ACTION', message: '' } })
    await user.click(screen.getByRole('gridcell', { name: 'e2, peão branco' }))
    expect(screen.getByRole('gridcell', { name: 'e2, peão branco, selecionada' })).toBeInTheDocument()
  })

  it('a move lost while the connection dropped does not lock the table', async () => {
    const { again } = table(first('opening'))
    const user = userEvent.setup()
    await user.click(await screen.findByRole('gridcell', { name: 'e2, peão branco' }))
    await user.click(screen.getByRole('gridcell', { name: 'e4, vazia, lance possível' }))
    again(first('opening'), { reconnecting: true })
    again(first('opening'), { reconnecting: false }) // back, and the server never had the move
    await user.click(screen.getByRole('gridcell', { name: 'e2, peão branco' }))
    expect(screen.getByRole('gridcell', { name: 'e2, peão branco, selecionada' })).toBeInTheDocument()
  })

  it("a refusal from before the table opened is not said on it", async () => {
    const { again } = table(first('opening'), { refused: { code: 'STALE_ACTION', message: '' } })
    await screen.findByRole('grid', { name: /^Casas do tabuleiro/ })
    expect(screen.queryByText('A mesa mudou antes da sua jogada chegar.')).toBeNull()
    again(first('opening'), { refused: { code: 'NOT_YOUR_TURN', message: '' } })
    expect(screen.getByText(/vez/i, { selector: '.chess-toast' })).toBeInTheDocument()
  })

  it('nothing plays behind the promotion sheet', async () => {
    const { container } = table(first('promotion_knight'))
    const user = userEvent.setup()
    await user.click(await screen.findByRole('gridcell', { name: 'a7, peão branco' }))
    expect(container.querySelector('.chess-play')).not.toHaveAttribute('inert')
    await user.click(screen.getByRole('gridcell', { name: 'a8, vazia, lance possível' }))
    expect(container.querySelector('.chess-play')).toHaveAttribute('inert')
  })

  it('closes the promotion sheet on Escape, sending nothing', async () => {
    const { sent } = table(first('promotion_knight'))
    const user = userEvent.setup()
    await user.click(await screen.findByRole('gridcell', { name: 'a7, peão branco' }))
    await user.click(screen.getByRole('gridcell', { name: 'a8, vazia, lance possível' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Promover o peão a' })).toBeNull()
    expect(sent).toEqual([])
  })

  it('one square of the flat board takes the tab; the arrows walk the board', async () => {
    table(first('opening'))
    const cells = await screen.findAllByRole('gridcell')
    expect(cells.filter((c) => c.tabIndex === 0)).toHaveLength(1)
    const user = userEvent.setup()
    screen.getByRole('gridcell', { name: 'e1, rei branco' }).focus()
    await user.keyboard('{ArrowUp}{ArrowRight}')
    expect(document.activeElement).toBe(screen.getByRole('gridcell', { name: 'f2, peão branco' }))
  })
})

describe('ChessTable on the phone, found in review', () => {
  const phone = () => {
    const original = window.matchMedia
    window.matchMedia = ((query: string) => ({ matches: true, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {},
      addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia
    return () => { window.matchMedia = original }
  }

  it('gives the focus back to "Jogadas" when the book closes', async () => {
    const restore = phone()
    try {
      table(first('opening'))
      const user = userEvent.setup()
      const open = await screen.findByRole('button', { name: 'Jogadas' })
      await user.click(open)
      await user.click(screen.getByRole('button', { name: 'Fechar e jogar' }))
      expect(document.activeElement).toBe(open)
    } finally { restore() }
  })

  it("the 3D table's book sheet carries the moves for screen readers", with3d(async () => {
    const restore = phone()
    try {
      table(last('opening'))
      await up()
      await userEvent.setup().click(await screen.findByRole('button', { name: 'Jogadas' }))
      const sheet = screen.getByRole('dialog', { name: 'Caderno com as jogadas e os eventos de caos' })
      expect(within(sheet).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['1.e4e5', '2.Cf3Cc6'])
    } finally { restore() }
  }))
})

