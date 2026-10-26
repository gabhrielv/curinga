import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DESKTOP } from '../../design/useMedia'
import type { PokerView } from '../../net/protocol'
import { ActionBar } from './ActionBar'
import { pokerSeat, pokerView } from './fixtures'
import { PokerTable } from './PokerTable'
import { WildChoice } from './WildChoice'

const NAMES = ['ana', 'A Rocha', 'bia']
const FLOP = ['KS', '7D', 'QH']
const TITLE = 'Escolha a carta que vira o seu curinga'
const desktop = () => vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === DESKTOP, addEventListener: () => {}, removeEventListener: () => {} })))
const names = (buttons: HTMLElement[]) => buttons.map((b) => b.getAttribute('aria-label'))

/**
 * The flop is out and the hand waits on `chooser`'s Coringa, played before the flop, as the server
 * shows it: nobody bets (`to_act` null), the chooser's seat says so, and only the chooser (me when
 * it is seat 0) gets the flop's cards and `choose_wild`.
 */
function choosing(chooser: number, you: Partial<NonNullable<PokerView['you']>> = {}): PokerView {
  const base = pokerView()
  return pokerView({
    phase: 'choosing', street: 'flop', board: FLOP, to_act: null, current_bet: 0,
    seats: [0, 1, 2].map((seat) => pokerSeat(seat, { choosing: seat === chooser })),
    events: { active: [{ id: 'poker.wild_card', params: {}, owner: chooser, remaining: 1, street: 'preflop', at: 3 }], pending: [] },
    you: {
      ...base.you!, to_call: 0, raise: { min: 40, max: 980 },
      legal: chooser === 0 ? ['choose_wild'] : [], wild_choices: chooser === 0 ? FLOP : null, ...you,
    },
  })
}

describe('WildChoice', () => {
  it('shows the flop cards and sends choose_wild', async () => {
    const onAction = vi.fn()
    render(<WildChoice view={choosing(0)} onAction={onAction} />)
    const panel = within(screen.getByRole('group', { name: TITLE }))
    expect(panel.getByText(TITLE)).toBeInTheDocument()
    expect(names(panel.getAllByRole('button'))).toEqual(['rei de espadas', '7 de ouros', 'dama de copas'])
    // Each card is a real card face, and every target is large enough for a thumb.
    for (const button of panel.getAllByRole('button')) expect(button).toHaveClass('min-h-11', 'min-w-11')
    await userEvent.click(panel.getByRole('button', { name: '7 de ouros' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'choose_wild', card: '7D' })
  })

  it('is hidden when wild_choices is null', () => {
    const { container, rerender } = render(<WildChoice view={choosing(1)} onAction={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<WildChoice view={choosing(1, { wild_choices: null })} onAction={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<WildChoice view={{ ...choosing(1), you: null }} onAction={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('is played from the keyboard', async () => {
    const onAction = vi.fn()
    render(<><button type="button">antes</button><WildChoice view={choosing(0)} onAction={onAction} /></>)
    screen.getByRole('button', { name: 'antes' }).focus()
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'rei de espadas' })).toHaveFocus()
    await userEvent.tab()
    expect(screen.getByRole('button', { name: '7 de ouros' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'choose_wild', card: '7D' })
  })

  it('takes the focus when it opens on a lost focus (the bet buttons just left), never from elsewhere', () => {
    const { unmount } = render(<WildChoice view={choosing(0)} onAction={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'rei de espadas' })).toHaveFocus()
    unmount()
    render(<><input aria-label="conversa" autoFocus /><WildChoice view={choosing(0)} onAction={vi.fn()} /></>)
    expect(screen.getByRole('textbox', { name: 'conversa' })).toHaveFocus()
  })

  it('names the choice in English too', async () => {
    const { i18n } = await import('../../i18n')
    await i18n.changeLanguage('en')
    try {
      render(<WildChoice view={choosing(0)} onAction={vi.fn()} />)
      const panel = within(screen.getByRole('group', { name: 'Choose the card that becomes your wild' }))
      expect(names(panel.getAllByRole('button'))).toEqual(['king of spades', '7 of diamonds', 'queen of hearts'])
    } finally {
      await i18n.changeLanguage('pt-BR')
    }
  })
})

describe('ActionBar', () => {
  it('ActionBar: nothing to bet in choosing', () => {
    // Neither the chooser (its only legal action is the choice) nor anyone else bets while a Coringa is chosen.
    for (const view of [choosing(0), choosing(1)]) {
      for (const row of [false, true]) {
        const { container, unmount } = render(<ActionBar view={view} you={view.you!} onAction={vi.fn()} row={row} />)
        expect(container).toBeEmptyDOMElement()
        unmount()
      }
    }
  })
})

describe('the table while a Coringa played before the flop is chosen', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('another seat choosing shows who is choosing', () => {
    const deadlines = { '1': Date.now() + 20_000 }
    const { rerender } = render(<PokerTable view={choosing(1)} names={NAMES} onAction={vi.fn()} deadlines={deadlines} />)
    const mine = within(screen.getByRole('region', { name: 'Seu lugar' }))
    expect(mine.getByText('A Rocha escolhe o curinga')).toBeInTheDocument()
    // The choice has its own 30 s (spec F2 §3.4): its clock runs in my bar and on the chooser's plate.
    expect(mine.getByRole('timer')).toHaveTextContent('20s')
    const rock = screen.getByRole('region', { name: 'A Rocha' })
    expect(within(rock).getByRole('timer')).toHaveTextContent('20s')
    expect(screen.queryByRole('group', { name: TITLE })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Desistir' })).toBeNull()
    // A spectator is told too.
    rerender(<PokerTable view={{ ...choosing(1), you: null }} names={NAMES} deadlines={deadlines} />)
    expect(screen.getByText('A Rocha escolhe o curinga')).toBeInTheDocument()
  })

  it('says who is choosing in English too', async () => {
    const { i18n } = await import('../../i18n')
    await i18n.changeLanguage('en')
    try {
      render(<PokerTable view={choosing(2)} names={NAMES} onAction={vi.fn()} />)
      expect(screen.getByText('bia is choosing the wild')).toBeInTheDocument()
    } finally {
      await i18n.changeLanguage('pt-BR')
    }
  })

  it('my choice takes the place of the bets and the chaos hand in my seat, with its own clock', async () => {
    const onAction = vi.fn()
    const view = choosing(0, { chaos_hand: ['poker.spy_card'], needs: [{}], playable_cards: [] })
    render(<PokerTable view={view} names={NAMES} onAction={onAction} deadlines={{ '0': Date.now() + 20_000 }} />)
    const mine = within(screen.getByRole('region', { name: 'Seu lugar' }))
    expect(mine.getByText('Sua vez')).toBeInTheDocument()
    expect(mine.getByRole('timer')).toHaveTextContent('20s')
    expect(mine.queryByRole('button', { name: 'Desistir' })).toBeNull()
    expect(mine.queryByRole('heading', { name: 'Suas cartas de caos' })).toBeNull()
    const panel = within(mine.getByRole('group', { name: TITLE }))
    await userEvent.click(panel.getByRole('button', { name: 'dama de copas' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'choose_wild', card: 'QH' })
  })

  it('on the desktop, my choice opens beside my cards and the bar says who is choosing', async () => {
    desktop()
    const onAction = vi.fn()
    const { rerender } = render(<PokerTable view={choosing(0)} names={NAMES} onAction={onAction} />)
    const mine = within(screen.getByRole('region', { name: 'Seu lugar' }))
    expect(mine.queryByRole('button', { name: 'Desistir' })).toBeNull()
    await userEvent.click(within(mine.getByRole('group', { name: TITLE })).getByRole('button', { name: 'rei de espadas' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'choose_wild', card: 'KS' })
    rerender(<PokerTable view={choosing(1)} names={NAMES} onAction={onAction} />)
    expect(mine.getByText('A Rocha escolhe o curinga')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: TITLE })).toBeNull()
  })

  it('shows no clock when nobody decides, whatever deadline is left over', () => {
    // An all-in run-out: nobody bets and nobody chooses.
    const view = pokerView({ to_act: null, you: { ...pokerView().you!, legal: [] } })
    render(<PokerTable view={view} names={NAMES} onAction={vi.fn()} deadlines={{ '0': Date.now() + 20_000, '1': Date.now() + 20_000 }} />)
    expect(screen.queryByRole('timer')).toBeNull()
  })
})
