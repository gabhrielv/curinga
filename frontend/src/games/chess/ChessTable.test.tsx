import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../../design/motion'
import type { ActionPayload, ChessView } from '../../net/protocol'
import { useRewardStore } from '../../rewards/store'
import { story } from '../../run/dev/stories'
import { ChessTable, type ChessTableProps } from './ChessTable'
import { ChessScene } from './scene/Scene'
import { TableController } from './scene/sync'
import { CARD_SCENARIOS, type Duel, DUELS, SCENARIOS } from './scene/harness'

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

  it('shows the other side\'s cards as backs only, and tells me of a new card', async () => {
    const views = CARD_SCENARIOS.new_card.views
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
    const views = CARD_SCENARIOS.ice_slides.views // the Ice, Kd1 Kd8, Ra4 slides to a5
    const { rerender } = table(views[0]!)
    for (const v of views.slice(1)) rerender(<StrictMode><ChessTable view={v} names={['Ana', 'Bia']} botLevel="club" /></StrictMode>)
    const book = await screen.findByRole('region', { name: 'Caderno com as jogadas e os eventos de caos' })
    expect(within(book).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['1.Rd1Rd8', '2.Ta5'])
    expect(within(book).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Gelo Brancas · lance 1'])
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
    const told = () => (apply.mock.calls as unknown[][]).filter(([v]) => v === first('opening'))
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

/** A phone's screen; gives the function that takes it back. */
const phone = () => {
  const original = window.matchMedia
  window.matchMedia = ((query: string) => ({ matches: true, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia
  return () => { window.matchMedia = original }
}

describe('ChessTable on the phone, found in review', () => {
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

  // Bug found while testing (24/12/2026): "Branco · bot do…", cut by the cards beside it.
  it("says on the AI's plate who plays, and leaves the colour to the board", async () => {
    const restore = phone()
    try {
      const { container } = table(first('opening'))
      await screen.findByText('Bot Clube')
      expect(container.querySelector('.chess-opp .what')).toHaveTextContent(/^Stockfish$/)
    } finally { restore() }
  })

  // Bug found by the owner on the iPhone (26/12/2026): the 3D table drew the page on a canvas, which Safari
  // stretched over the button that closes it, and which had room for the last moves only.
  it("the 3D table's book is a page I can read whole, with the way out after it", with3d(async () => {
    const restore = phone()
    try {
      table(last('opening'))
      await up()
      await userEvent.setup().click(await screen.findByRole('button', { name: 'Jogadas' }))
      const sheet = screen.getByRole('dialog', { name: 'Caderno com as jogadas e os eventos de caos' })
      expect(within(sheet).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['1.e4e5', '2.Cf3Cc6'])
      expect(within(sheet).getByText('Abertura do Cavalo do Rei').closest('.sr-only')).toBeNull()
      expect(sheet.querySelector('canvas')).toBeNull()
      expect(sheet.lastElementChild).toBe(within(sheet).getByRole('button', { name: 'Fechar e jogar' }))
    } finally { restore() }
  }))
})


describe("ChessTable: a run's fight", () => {
  const run = { view: story('elite')[0]!, onLeave: vi.fn() }
  beforeEach(() => setUserReducedMotion(true))
  afterEach(() => setUserReducedMotion(null))
  const at = (name: Duel, i: number) => DUELS[name].views.at(i)!
  const client = new QueryClient()
  const fight = async (view: ChessView, props: Partial<ChessTableProps> = {}) => {
    const sent: ActionPayload[] = []
    const ui = (v: ChessView, p: Partial<ChessTableProps> = {}) => (
      <StrictMode>
        <QueryClientProvider client={client}>
          <ChessTable view={v} names={['Você', 'O Coveiro']} botLevel="club" run={run} onAction={(a) => sent.push(a)} {...props} {...p} />
        </QueryClientProvider>
      </StrictMode>
    )
    const utils = render(ui(view))
    await up()
    return { ...utils, sent, again: (v: ChessView, p?: Partial<ChessTableProps>) => utils.rerender(ui(v, p)) }
  }
  const seal = () => screen.findByRole('button', { name: 'Pausar e ver a conta' })
  const slip = () => screen.findByRole('dialog', { name: 'Você deve à Casa' })
  const offer = () => screen.findByRole('region', { name: 'A casa oferece' })
  const play = () => document.querySelector('.chess-play')!

  // Bug found while testing on WebKit (26/12/2026): the book gave both sides 0:00,0, and nobody has a clock here.
  it('opens the book with no clocks over it', async () => {
    const restore = phone()
    try {
      await fight(at('duel', 0))
      await userEvent.setup().click(screen.getByRole('button', { name: 'Jogadas' }))
      const sheet = screen.getByRole('dialog', { name: 'Caderno com as jogadas e os eventos de caos' })
      expect(within(sheet).getByRole('region')).toBeInTheDocument()
      expect(sheet).not.toHaveTextContent('0:00')
    } finally { restore() }
  })

  it("has the seal in the corner, the rival's name on the plate, and no clock on either", async () => {
    await fight(at('duel', 0))
    expect((await seal()).closest('.chess-corner')).not.toBeNull()
    expect(document.querySelector('.chess-opp .who')).toHaveTextContent('O Coveiro')
    expect(document.querySelector('.chess-ph-clock')).toBeNull()
  })

  it('a table of a room never shows the house', async () => {
    table(first('opening'))
    await up()
    expect(screen.queryByRole('button', { name: 'Pausar e ver a conta' })).toBeNull()
    expect(document.querySelector('.house-strip')).toBeNull()
    expect(document.querySelectorAll('.chess-ph-clock')).toHaveLength(2)
  })

  it('the seal stops the table, and Continuar gives it back', async () => {
    const { sent } = await fight(at('duel', 0))
    fireEvent.click(await seal())
    const paper = await slip()
    expect(play()).toHaveAttribute('inert')
    fireEvent.click(within(paper).getByRole('button', { name: 'Continuar' }))
    await waitFor(() => expect(play()).not.toHaveAttribute('inert'))
    const move = at('duel', 0).you!.moves[0]!
    fireEvent.click(screen.getByRole('gridcell', { name: new RegExp(`^${move.from}, `) }))
    fireEvent.click(screen.getByRole('gridcell', { name: new RegExp(`^${move.to}, .*lance possível`) }))
    expect(sent).toMatchObject([{ kind: 'move', from: move.from, to: move.to }])
  })

  it('the pause stops the 3D table too', with3d(async () => {
    const pausedAt = vi.spyOn(TableController.prototype, 'setPaused')
    try {
      await fight(at('duel', 0))
      fireEvent.click(await seal())
      await slip()
      expect(pausedAt).toHaveBeenLastCalledWith(expect.any(Number))
    } finally { pausedAt.mockRestore() }
  }))

  it('asks from the slip; the card I keep comes to my hand', async () => {
    const { sent, again } = await fight(at('duel', 0))
    fireEvent.click(await seal())
    fireEvent.click(within(await slip()).getByRole('button', { name: /^Pedir carta/ }))
    expect(sent).toEqual([{ kind: 'ask_card', pay: 'debt' }])
    again(at('duel', 1))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const cards = await offer()
    expect(cards).toHaveTextContent('Dois lances agora. O 2º não captura nem dá xeque.')
    fireEvent.click(within(cards).getByRole('button', { name: 'Ficar com Pressa' }))
    expect(sent.at(-1)).toEqual({ kind: 'take_card', index: 1 })
    again(at('duel', 2))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'A casa oferece' })).toBeNull())
    expect(within(screen.getByRole('group', { name: 'Suas cartas de caos' })).getByRole('button', { name: 'Ler a carta Pressa' })).toBeInTheDocument()
  })

  it('the offer steps aside with a tap, so that I read the board, and waits while I read a card of mine', async () => {
    await fight(at('duel', 1))
    const cards = await offer()
    fireEvent.click(within(cards).getByRole('button', { name: 'Ver a mesa' }))
    expect(within(cards).queryByRole('button', { name: /^Ficar com/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ler a carta Muralha' }))
    expect(screen.queryByRole('region', { name: 'A casa oferece' })).toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(within(await offer()).getByRole('button', { name: 'Voltar às cartas' }))
    expect(within(await offer()).getAllByRole('button', { name: /^Ficar com/ })).toHaveLength(2)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it("says in how many moves the boss's next card comes", async () => {
    const { again } = await fight(at('duel_lava', 0))
    const next = () => document.querySelector('.chess-next')!
    expect(next()).toHaveTextContent('Lava do chefe: em 2 lances')
    again(at('duel_lava', 2))
    expect(next()).toHaveTextContent('Lava do chefe: em 1 lance')
    again(at('duel_lava', 4))
    expect(next()).toHaveTextContent('Lava do chefe: neste lance')
    again(at('duel', 0)) // a fight with no boss
    expect(next()).toHaveTextContent('Próximo turno: nada anunciado')
  })

  it('takes a move back when the fight allows it, and O Grão-Mestre does not', async () => {
    const { again } = await fight(at('duel_takeback', 2))
    expect(screen.getByRole('button', { name: 'Voltar lance' })).toBeInTheDocument()
    again(at('duel_grandmaster', 2))
    expect(screen.queryByRole('button', { name: 'Voltar lance' })).toBeNull()
  })

  it('giving up says that it loses the fight, before it does', async () => {
    const { sent } = await fight(at('duel', 0))
    fireEvent.click(screen.getByRole('button', { name: 'Desistir da luta' }))
    expect(sent).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Perder a luta?' }))
    expect(sent).toEqual([{ kind: 'resign' }])
  })

  it('a hand longer than three keeps every card in reach', async () => {
    const view = at('duel', 0), chaos_hand = ['chess.wall', 'chess.haste', 'chess.lava', 'chess.shield', 'chess.ice', 'chess.fog']
    await fight({ ...view, you: { ...view.you!, chaos_hand, blocked: chaos_hand.map(() => null), needs: chaos_hand.map(() => null) } })
    const hand = screen.getByRole('group', { name: 'Suas cartas de caos' })
    expect(within(hand).getAllByRole('button', { name: /^Ler a carta/ })).toHaveLength(6)
    expect(hand.closest('.chess-actions')).toHaveAttribute('data-many')
  })

  it('at the end the bar is the way back to the account, and the seal is gone', async () => {
    const onLeave = vi.fn()
    await fight(at('duel_won', -1), { leave: { label: 'Ver a conta', onLeave } })
    fireEvent.click(await screen.findByRole('button', { name: 'Ver a conta' }))
    expect(onLeave).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: 'Pausar e ver a conta' })).toBeNull()
  })
})
