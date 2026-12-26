import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../../design/motion'
import type { BlackjackView } from '../../net/protocol'
import { story } from '../../run/dev/stories'
import { BlackjackTable, type BlackjackTableProps } from './BlackjackTable'
import { SCENARIOS, type ScenarioName } from './scene/harness'

function makeView(overrides: Partial<BlackjackView> = {}): BlackjackView {
  return {
    game: 'blackjack', phase: 'playing', round: 2, total_rounds: 10, target: 21, dealer_threshold: 17,
    min_bet: 10,
    dealer: { cards: ['9D'], hidden: 1, total: 9, peeked: false, hole_shown: null },
    seats: [
      { seat: 0, chips: 990, eliminated: false, bet: 10, chaos_hand_size: 1, chaos_hand: null, pending_discard: false,
        hands: [{ cards: ['TS', '6S'], bet: 10, total: 16, soft: false, doubled: false, stood: false, busted: false, cursed: false, cursed_at: null, bust_pending: false, surrendered: false, refund: 0, joker_values: [], five_card: false, gala: 1, five_pays: 0, jokers_due: 0 }] },
      { seat: 1, chips: 1010, eliminated: false, bet: 10, chaos_hand_size: 0, chaos_hand: null, pending_discard: false,
        hands: [{ cards: ['9H', '9C'], bet: 10, total: 18, soft: false, doubled: false, stood: true, busted: false, cursed: false, cursed_at: null, bust_pending: false, surrendered: false, refund: 0, joker_values: [], five_card: false, gala: 1, five_pays: 0, jokers_due: 0 }] },
    ],
    turn: { seat: 0, hand: 0 },
    events: { active: [] },
    plays: [],
    draft: { enabled: false, stake: null },
    shoe_remaining: 300,
    last_round: null,
    you: { seat: 0, chaos_hand: ['blackjack.moving_target'], legal: ['hit', 'stand', 'double'], playable_cards: [], bet_limits: { min: 10, max: 990 }, needs: [{}], next_card: null },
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

  it("shows the table's rule in play in an art deco cartouche, with who played it", () => {
    const view = makeView({ target: 19, events: { active: [{ id: 'blackjack.moving_target', params: { target: 19 }, owner: 1, remaining: 1 }] } })
    render(<BlackjackTable view={view} names={['Ana', 'Bot 2']} />)
    const cartouche = screen.getByRole('region', { name: 'Eventos de caos' })
    expect(within(cartouche).getByText('Limite 19')).toBeInTheDocument()
    expect(within(cartouche).getByText('Para a mesa toda · Bot 2')).toBeInTheDocument()
    expect(document.querySelector('.neon-glow')).toBeNull()
  })

  it('lets you bet within the limits', async () => {
    const onAction = vi.fn()
    const view = makeView({ phase: 'betting', turn: null, you: { seat: 0, chaos_hand: [], legal: ['bet'], playable_cards: [], bet_limits: { min: 10, max: 200 }, needs: [], next_card: null } })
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

  it('shows how many chaos cards the others hold, never which', () => {
    const view = makeView()
    view.seats[1] = { ...view.seats[1]!, chaos_hand_size: 2 }
    render(<BlackjackTable view={view} names={['Ana', 'Bot 2']} />)
    expect(screen.getByRole('region', { name: 'Bot 2' })).toHaveTextContent('2 cartas de caos')
  })

  it('offers discarding only the older chaos cards when the hand is full', async () => {
    const onAction = vi.fn()
    const hand = ['blackjack.moving_target', 'blackjack.cursed_card', 'blackjack.drunk_dealer', 'blackjack.bust_insurance']
    const view = makeView({ phase: 'discarding', turn: null, you: { seat: 0, chaos_hand: hand, legal: ['discard_card'], playable_cards: [], bet_limits: { min: 10, max: 990 }, needs: [{}, {}, {}, {}], next_card: null } })
    render(<BlackjackTable view={view} names={['Ana', 'Bot 2']} onAction={onAction} />)
    expect(screen.getAllByRole('button', { name: 'Descartar' })).toHaveLength(3)
    await userEvent.click(screen.getAllByRole('button', { name: 'Descartar' })[1]!)
    expect(onAction).toHaveBeenCalledWith({ kind: 'discard_card', index: 1 })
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

  it('shows me the hole card under my Carta virada, and says only I see it', () => {
    const { rerender } = render(<BlackjackTable view={makeView()} names={['Ana', 'Bot 2']} />)
    expect(screen.queryByText('Só você vê a carta escondida')).toBeNull()
    rerender(<BlackjackTable view={makeView({ dealer: { cards: ['9D', '7H'], hidden: 0, total: 16, peeked: true, hole_shown: 'you' } })} names={['Ana', 'Bot 2']} />)
    const dealer = within(screen.getByRole('region', { name: 'Dealer' }))
    expect(dealer.queryByRole('img', { name: 'carta virada para baixo' })).toBeNull()
    expect(dealer.getByRole('img', { name: '7 de copas' })).toBeInTheDocument()
    expect(screen.getByText('Só você vê a carta escondida')).toBeInTheDocument()
  })

  it("shows me the shoe's next card under my Carta virada+", () => {
    const { rerender } = render(<BlackjackTable view={SCENARIOS.plus_faceup_mine.views[3]!} names={['Ana', 'Bot 2']} />)
    expect(screen.getByText('Próxima do sapato, só para você: 7 de ouros')).toBeInTheDocument()
    rerender(<BlackjackTable view={SCENARIOS.plus_faceup_mine.views[4]!} names={['Ana', 'Bot 2']} />)
    expect(screen.queryByText(/Próxima do sapato/)).toBeNull()
  })
})

describe('BlackjackTable: the chaos cards', () => {
  const NAMES = ['Bia', 'A Rocha', 'Ana', 'O Maníaco', 'Davi', 'O Pescador']
  const own = (name: ScenarioName, i: number): BlackjackView => structuredClone(SCENARIOS[name].views.at(i)!)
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

  it("a run's improved cards say so: mine with what they add, the ones in play with what they do", async () => {
    const { onAction, unmount } = table(own('plus_limit_mine', 2))
    expect(card('Limite móvel+').getByText('Melhorada: escolhe qualquer limite de 19 a 25.')).toBeInTheDocument()
    await userEvent.click(card('Limite móvel+').getByRole('button', { name: 'Limite 23' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'play_card', index: 0, choice: 23 })
    unmount()
    const gala = table(own('plus_gala_rival', 4))
    expect(screen.getByRole('listitem', { name: 'Rodada de gala+ · A Rocha' })).toHaveTextContent('Se esta mão vencer, paga 3 para 1')
    gala.unmount()
    table(own('plus_drunk_rival', 4))
    const rules = within(screen.getByRole('region', { name: 'Eventos de caos' }))
    expect(rules.getByText('Dealer bêbado+')).toBeInTheDocument()
    expect(rules.getByText(/2 rodadas · A Rocha$/)).toBeInTheDocument()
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
    const views = SCENARIOS.gala_split_choice.views
    const at = views.findIndex((v) => (v.you?.needs[0]?.hand?.length ?? 0) > 1)
    const { onAction } = table(own('gala_split_choice', at))
    const hands = views[at]!.you!.needs[0]!.hand!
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
    const at = SCENARIOS.insurance_bust.views.findIndex((v) => v.you?.legal.includes('accept_bust'))
    const { onAction } = table(own('insurance_bust', at))
    expect(screen.getByRole('button', { name: 'Aceitar estouro' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Usar seguro de estouro' }))
    expect(onAction).toHaveBeenCalledWith({ kind: 'play_card', index: 0 })
  })

  it("lists the table's rules in play and this round's cards, with who played each", () => {
    const view = own('two_collective', 11)
    view.plays.push({ id: 'blackjack.face_up', owner: 3, hand: null, params: {}, upgraded: false })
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

describe("BlackjackTable: a run's fight", () => {
  beforeEach(() => setUserReducedMotion(true))
  afterEach(() => setUserReducedMotion(null))
  const seal = () => screen.getByRole('button', { name: 'Pausar e ver a conta' })
  const duel = (name: ScenarioName, i: number) => SCENARIOS[name].views.at(i)!
  function fight(view: BlackjackView, props: Partial<BlackjackTableProps> = {}) {
    const onAction = vi.fn(), client = new QueryClient()
    const node = (v: BlackjackView, more: Partial<BlackjackTableProps> = {}) => (
      <QueryClientProvider client={client}>
        <BlackjackTable view={v} names={['Ana', 'Sereno']} onAction={onAction} run={{ view: story('elite')[0]!, onLeave: vi.fn() }} {...props} {...more} />
      </QueryClientProvider>
    )
    const r = render(node(view))
    return { onAction, rerender: (v: BlackjackView, more?: Partial<BlackjackTableProps>) => r.rerender(node(v, more)) }
  }

  it('a room never shows the house', () => {
    render(<BlackjackTable view={makeView()} names={['Ana', 'Bot 2']} onAction={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Pausar e ver a conta' })).toBeNull()
  })

  it('the pause stops the table under it and says the debt; an ask comes back as an offer', async () => {
    const { onAction, rerender } = fight(duel('duel', 2))
    await userEvent.click(seal())
    const slip = screen.getByRole('dialog', { name: 'Você deve à Casa' })
    expect(within(slip).getByTestId('sum')).toHaveTextContent('12.000')
    expect(screen.getByText('Sua vez').closest('[inert]')).not.toBeNull()
    await userEvent.click(within(slip).getByRole('button', { name: 'Pedir carta 1.000' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'ask_card', pay: 'debt' })
    rerender(duel('duel', 3))
    const offer = await screen.findByRole('region', { name: 'A casa oferece' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await userEvent.click(within(offer).getByRole('button', { name: 'Ficar com Bandeira branca' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'take_card', index: 1 })
  })

  it('an ask the server refuses can be made again', async () => {
    const { onAction, rerender } = fight(duel('duel', 2))
    await userEvent.click(seal())
    const ask = () => screen.getByRole('button', { name: 'Pedir carta 1.000' })
    await userEvent.click(ask())
    expect(ask()).toBeDisabled()
    rerender(duel('duel', 2), { refused: { code: 'ILLEGAL_ACTION', message: 'no' } })
    await userEvent.click(ask())
    expect(onAction).toHaveBeenCalledTimes(2)
  })

  it('says the limit announced for the next round', () => {
    fight(duel('duel_limit', 5))
    expect(screen.getByText('Próxima rodada: limite 19')).toBeInTheDocument()
  })

  it('the bets start at the minimum the fight asks', () => {
    const view = duel('duel_doubles', 1)
    expect(view.min_bet).toBe(50)
    fight(view)
    expect(screen.getByRole('button', { name: /^Aposta.* 50$/ })).toBeInTheDocument()
  })

  it('at the end the way on is the account, and the seal is gone', async () => {
    const onLeave = vi.fn()
    fight(duel('duel_won', -1), { leave: { label: 'Ver a conta', onLeave } })
    await userEvent.click(screen.getByRole('button', { name: 'Ver a conta' }))
    expect(onLeave).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: 'Pausar e ver a conta' })).toBeNull()
  })
})
