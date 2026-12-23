import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { BlackjackView } from '../../net/protocol'
import { BlackjackTable } from './BlackjackTable'
import { OWN_SCENARIOS, type OwnScenarioName } from './scene/harness'

function makeView(overrides: Partial<BlackjackView> = {}): BlackjackView {
  return {
    game: 'blackjack', phase: 'playing', round: 2, total_rounds: 10, target: 21, dealer_threshold: 17,
    min_bet: 10,
    dealer: { cards: ['9D'], hidden: 1, total: 9, peeked: false, hole_shown: null },
    seats: [
      { seat: 0, chips: 990, eliminated: false, bet: 10, insurance_uses: 0, chaos_hand_size: 1, chaos_hand: null, pending_discard: false,
        hands: [{ cards: ['TS', '6S'], bet: 10, total: 16, soft: false, doubled: false, stood: false, busted: false, cursed: false, cursed_at: null, bust_pending: false, surrendered: false, refund: 0, joker_values: [], five_card: false }] },
      { seat: 1, chips: 1010, eliminated: false, bet: 10, insurance_uses: 0, chaos_hand_size: 0, chaos_hand: null, pending_discard: false,
        hands: [{ cards: ['9H', '9C'], bet: 10, total: 18, soft: false, doubled: false, stood: true, busted: false, cursed: false, cursed_at: null, bust_pending: false, surrendered: false, refund: 0, joker_values: [], five_card: false }] },
    ],
    turn: { seat: 0, hand: 0 },
    events: { active: [], pending: [] },
    draft: { enabled: false, stake: null },
    shoe_remaining: 300,
    last_round: null,
    you: { seat: 0, chaos_hand: ['blackjack.moving_target'], legal: ['hit', 'stand', 'double'], playable_cards: [], bet_limits: { min: 10, max: 990 }, card_choices: [] },
    ...overrides,
  }
}

describe('BlackjackTable', () => {
  it('shows only the legal actions and sends intents', async () => {
    const onAction = vi.fn()
    render(<BlackjackTable view={makeView()} names={['Ana', 'Bot 2']} onAction={onAction} />)
    expect(screen.getByText('Sua vez')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Dividir' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Pedir' }))
    expect(onAction).toHaveBeenCalledWith({ kind: 'hit' })
  })

  it('burns the cursed card where the view says, not the last card', () => {
    const seats = makeView().seats
    const hand = { ...seats[0]!.hands[0]!, cards: ['8S', '3H', '5D'], total: 16, cursed: true, cursed_at: 1 }
    render(<BlackjackTable view={makeView({ seats: [{ ...seats[0]!, hands: [hand] }, seats[1]!] })} names={['Ana', 'Bot 2']} onAction={vi.fn()} />)
    expect(screen.getByLabelText('3 de copas, amaldiçoada')).toBeInTheDocument()
    expect(screen.getByLabelText('5 de ouros')).toBeInTheDocument()
  })

  it('shows your countdown from the server deadline', () => {
    render(<BlackjackTable view={makeView()} names={['Ana', 'Bot 2']} onAction={vi.fn()} deadlines={{ '0': Date.now() + 12_000 }} />)
    expect(screen.getByRole('timer')).toHaveTextContent('12s')
  })

  it('renders the hidden dealer card face down', () => {
    render(<BlackjackTable view={makeView()} names={['Ana', 'Bot 2']} />)
    expect(screen.getAllByRole('img', { name: 'carta virada para baixo' })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Pedir' })).toBeNull() // read-only without onAction
  })

  it('shows the active chaos event in an art deco cartouche and the next one below it', () => {
    const view = makeView({
      target: 19,
      events: {
        active: [{ id: 'blackjack.moving_target', params: { target: 19 }, owner: 1, remaining: 1 }],
        pending: [{ id: 'blackjack.drunk_dealer', params: { variant: 'stand_on_15', threshold: 15 }, owner: null, remaining: 1 }],
      },
    })
    render(<BlackjackTable view={view} names={['Ana', 'Bot 2']} />)
    const cartouche = screen.getByRole('region', { name: 'Eventos de caos' })
    expect(cartouche).toHaveTextContent('Limite móvel')
    expect(screen.getByText('O alvo vira 19 nesta rodada. O dealer para em 15.')).toBeInTheDocument()
    expect(screen.getByText('jogada por Bot 2')).toBeInTheDocument()
    expect(screen.getByText('Próximo turno:')).toBeInTheDocument()
    expect(screen.getByText('Dealer bêbado')).toBeInTheDocument()
    expect(document.querySelector('.neon-glow')).toBeNull()
  })

  it('lets you bet within the limits', async () => {
    const onAction = vi.fn()
    const view = makeView({ phase: 'betting', turn: null, you: { seat: 0, chaos_hand: [], legal: ['bet'], playable_cards: [], bet_limits: { min: 10, max: 200 }, card_choices: [] } })
    render(<BlackjackTable view={view} names={['Ana', 'Bot 2']} onAction={onAction} />)
    await userEvent.click(screen.getByRole('button', { name: '200' }))
    await userEvent.click(screen.getByRole('button', { name: 'Apostar 200' }))
    expect(onAction).toHaveBeenCalledWith({ kind: 'bet', amount: 200 })
  })

  it('shows my balance on a plaque that holds the old value while a reward plays', () => {
    render(<BlackjackTable view={makeView()} names={['Ana', 'Bot 2']} onAction={vi.fn()} held={980} />)
    expect(screen.getByTestId('balance-value')).toHaveTextContent('980')
  })

  it('shows my real balance on the plaque when no reward is playing', () => {
    render(<BlackjackTable view={makeView()} names={['Ana', 'Bot 2']} onAction={vi.fn()} />)
    expect(screen.getByTestId('balance-value')).toHaveTextContent('990')
  })

  it('draws the art deco fan behind the dealer, on a stage the rewards can shake', () => {
    render(<BlackjackTable view={makeView()} names={['Ana', 'Bot 2']} />)
    expect(document.querySelector('[data-reward="fan"] [data-reward="fan-sweep"]')).not.toBeNull()
    const stage = document.querySelector('[data-reward="stage"]')!
    expect(stage.className).toMatch(/\brelative\b/)
    expect(stage.className).toMatch(/\boverflow-hidden\b/)
  })

  it('offers to play only the cards the server says are playable', () => {
    const view = makeView({
      phase: 'betting', turn: null,
      you: { seat: 0, chaos_hand: ['blackjack.moving_target', 'blackjack.bust_insurance'], legal: ['bet', 'play_card'],
        playable_cards: [1], bet_limits: { min: 10, max: 990 }, card_choices: [] },
    })
    render(<BlackjackTable view={view} names={['Ana', 'Bot 2']} onAction={vi.fn()} />)
    const buttons = screen.getAllByRole('button', { name: 'Jogar' })
    expect(buttons).toHaveLength(1)
    expect(buttons[0]!.closest('li')).toHaveTextContent('Seguro de estouro')
  })

  it('shows how many chaos cards the others hold, never which', () => {
    const view = makeView()
    view.seats[1] = { ...view.seats[1]!, chaos_hand_size: 2 }
    render(<BlackjackTable view={view} names={['Ana', 'Bot 2']} />)
    expect(screen.getByRole('region', { name: 'Bot 2' })).toHaveTextContent('2 cartas de caos')
  })

  it('offers discarding only the older chaos cards when the hand is full', async () => {
    const onAction = vi.fn()
    const hand = ['blackjack.moving_target', 'blackjack.cursed_card', 'blackjack.drunk_dealer', 'blackjack.bust_insurance']
    const view = makeView({ phase: 'discarding', turn: null, you: { seat: 0, chaos_hand: hand, legal: ['discard_card'], playable_cards: [], bet_limits: { min: 10, max: 990 }, card_choices: [] } })
    render(<BlackjackTable view={view} names={['Ana', 'Bot 2']} onAction={onAction} />)
    expect(screen.getAllByRole('button', { name: 'Descartar' })).toHaveLength(3)
    await userEvent.click(screen.getAllByRole('button', { name: 'Descartar' })[1]!)
    expect(onAction).toHaveBeenCalledWith({ kind: 'discard_card', index: 1 })
  })

  it('offers Render only when the server allows a surrender, and sends it', async () => {
    const onAction = vi.fn()
    const { rerender } = render(<BlackjackTable view={makeView()} names={['Ana', 'Bot 2']} onAction={onAction} />)
    expect(screen.queryByRole('button', { name: 'Render' })).toBeNull()
    rerender(<BlackjackTable view={makeView({ you: { ...makeView().you!, legal: ['hit', 'stand', 'surrender'] } })} names={['Ana', 'Bot 2']} onAction={onAction} />)
    await userEvent.click(screen.getByRole('button', { name: 'Render' }))
    expect(onAction).toHaveBeenCalledWith({ kind: 'surrender' })
  })

  it("shows the Curinga's joker with what it counts", () => {
    const seats = makeView().seats
    const hand = { ...seats[0]!.hands[0]!, cards: ['**', '5H', '9S'], total: 21, joker_values: [7] }
    render(<BlackjackTable view={makeView({ seats: [{ ...seats[0]!, hands: [hand] }, seats[1]!] })} names={['Ana', 'Bot 2']} />)
    expect(screen.getByRole('img', { name: 'Curinga, vale 7' })).toBeInTheDocument()
  })

  it('says when a hand gave up and when one stood on five cards', () => {
    const seats = makeView().seats
    const gaveUp = { ...seats[0]!.hands[0]!, surrendered: true, refund: 5, stood: true }
    const five = { ...seats[1]!.hands[0]!, cards: ['2H', '3C', '4D', '5S', '2C'], total: 16, five_card: true }
    render(<BlackjackTable view={makeView({ seats: [{ ...seats[0]!, hands: [gaveUp] }, { ...seats[1]!, hands: [five] }] })} names={['Ana', 'Bot 2']} />)
    expect(within(screen.getByRole('region', { name: /Ana/ })).getByText(/Rendeu/)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Bot 2' })).getByText(/5 cartas/)).toBeInTheDocument()
  })

  it("lays out a free split's four hands, each named", () => {
    const seats = makeView().seats
    const hand = (cards: string[]) => ({ ...seats[0]!.hands[0]!, cards, total: 18 })
    const hands = [hand(['TS', '8H']), hand(['9C', '9D']), hand(['7S', 'JH']), hand(['8C', 'KD'])]
    render(<BlackjackTable view={makeView({ seats: [{ ...seats[0]!, hands }, seats[1]!], turn: { seat: 0, hand: 1 } })} names={['Ana', 'Bot 2']} />)
    const mine = within(screen.getByRole('region', { name: /Ana/ }))
    expect(mine.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Mão 1', 'Mão 2', 'Mão 3', 'Mão 4'])
  })

  it('lays the hole card face up under the Carta virada, and says when only I see it', () => {
    const open = (shown: 'all' | 'you') => makeView({ dealer: { cards: ['9D', '7H'], hidden: 0, total: 16, peeked: true, hole_shown: shown } })
    const { rerender } = render(<BlackjackTable view={open('all')} names={['Ana', 'Bot 2']} />)
    const dealer = () => within(screen.getByRole('region', { name: 'Dealer' }))
    expect(dealer().queryByRole('img', { name: 'carta virada para baixo' })).toBeNull()
    expect(dealer().getByRole('img', { name: '7 de copas' })).toBeInTheDocument()
    expect(screen.queryByText('Só você vê a carta escondida')).toBeNull()
    rerender(<BlackjackTable view={open('you')} names={['Ana', 'Bot 2']} />)
    expect(dealer().getByRole('img', { name: '7 de copas' })).toBeInTheDocument()
    expect(screen.getByText('Só você vê a carta escondida')).toBeInTheDocument()
  })
})

describe('BlackjackTable under the own-turn rules', () => {
  const NAMES = ['Bia', 'A Rocha', 'Ana', 'O Maníaco', 'Davi', 'O Pescador']
  const own = (name: OwnScenarioName, i: number): BlackjackView => structuredClone(OWN_SCENARIOS[name].views.at(i)!)
  const table = (view: BlackjackView) => {
    const onAction = vi.fn()
    return { onAction, ...render(<BlackjackTable view={view} names={NAMES} onAction={onAction} />) }
  }
  const card = (name: string) => within(screen.getByRole('listitem', { name }))

  it('each of my cards says its whole rule, and plays with one button on my turn', async () => {
    const { onAction } = table(own('play_two_types', 8))
    expect(card('Rodada de gala').getByText('Se a mão escolhida vencer, paga 2 para 1.')).toBeInTheDocument()
    expect(card('Carta virada').getByText('Só você vê a carta escondida do dealer nesta rodada.')).toBeInTheDocument()
    await userEvent.click(card('Rodada de gala').getByRole('button', { name: 'Jogar' }))
    expect(onAction).toHaveBeenCalledWith({ kind: 'play_card', index: 1 })
  })

  it('a card I may not play says why, off my turn too', () => {
    table(own('play_two_types', 6))
    expect(card('Rodada de gala').getByText('Jogue na sua vez.')).toBeInTheDocument()
    expect(card('Rodada de gala').queryByRole('button')).toBeNull()
  })

  it('a card that takes a number asks which one', async () => {
    const { onAction } = table(own('limit_19_table', 7))
    expect(card('Limite móvel').queryByRole('button', { name: 'Jogar' })).toBeNull()
    await userEvent.click(card('Limite móvel').getByRole('button', { name: 'Limite 25' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'play_card', index: 0, choice: 25 })
  })

  it('with my hand split, a card asks which hand before it goes; Voltar asks nothing', async () => {
    const views = OWN_SCENARIOS.gala_split_choice.views
    const at = views.findIndex((v) => (v.you?.needs?.[0]?.hand?.length ?? 0) > 1)
    const { onAction } = table(own('gala_split_choice', at))
    const hands = views[at]!.you!.needs![0]!.hand!
    await userEvent.click(card('Rodada de gala').getByRole('button', { name: 'Jogar' }))
    expect(onAction).not.toHaveBeenCalled()
    expect(card('Rodada de gala').getByText('Para qual mão?')).toBeInTheDocument()
    expect(card('Rodada de gala').getAllByRole('button')).toHaveLength(hands.length + 1)
    await userEvent.click(card('Rodada de gala').getByRole('button', { name: 'Voltar' }))
    expect(onAction).not.toHaveBeenCalled()
    await userEvent.click(card('Rodada de gala').getByRole('button', { name: 'Jogar' }))
    await userEvent.click(card('Rodada de gala').getByRole('button', { name: /^Mão 1 · / }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'play_card', index: 0, hand: hands[0] })
  })

  it('a bust with the Seguro in hand offers it', async () => {
    const at = OWN_SCENARIOS.insurance_bust.views.findIndex((v) => v.you?.legal.includes('accept_bust'))
    const { onAction } = table(own('insurance_bust', at))
    expect(screen.getByRole('button', { name: 'Aceitar estouro' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Usar seguro de estouro' }))
    expect(onAction).toHaveBeenCalledWith({ kind: 'play_card', index: 0 })
  })

  it("lists the table's rules in play and this round's cards, with who played each", () => {
    const view = own('two_collective', 11)
    view.plays!.push({ id: 'blackjack.face_up', owner: 3, hand: null, params: {}, upgraded: false })
    table(view)
    const rules = within(screen.getByRole('region', { name: 'Eventos de caos' }))
    expect(rules.getByText('Dealer bêbado')).toBeInTheDocument()
    expect(rules.getByText('O dealer para no 15 · A Rocha')).toBeInTheDocument()
    expect(rules.getByText('Limite 25')).toBeInTheDocument()
    expect(rules.getByText('Para a mesa toda · você')).toBeInTheDocument()
    const plays = within(screen.getByRole('list', { name: 'Cartas jogadas nesta rodada' })).getAllByRole('listitem')
    expect(plays.map((p) => p.textContent)).toEqual(['Carta virada · O Maníaco: Quem jogou vê a carta escondida'])
  })

  it("a card played for one hand of a split names the hand", () => {
    const view = own('gala_bot', 9)
    const seat = view.seats[1]!
    seat.hands.push(structuredClone(seat.hands[0]!))
    view.plays = [{ id: 'blackjack.gala_round', owner: 1, hand: 1, params: {}, upgraded: false }]
    table(view)
    expect(screen.getByRole('listitem', { name: 'Rodada de gala · A Rocha' })).toHaveTextContent('Rodada de gala · A Rocha · Mão 2: Se esta mão vencer, paga 2 para 1')
  })

  it('two cards that reach a limit of 19 are no blackjack', () => {
    const view = own('limit_19_table', 9)
    const seat = view.seats.find((s) => s.seat !== view.you!.seat)!
    seat.hands = [{ ...seat.hands[0]!, cards: ['TS', '9S'], total: 19, soft: false, busted: false, surrendered: false }]
    table(view)
    expect(within(screen.getByRole('region', { name: NAMES[seat.seat]! })).queryByText(/Blackjack!/)).toBeNull()
  })
})
