import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ptBR from '../../../i18n/pt-BR.json'
import type { ActionPayload, ChessView } from '../../../net/protocol'
import { useRewardStore } from '../../../rewards/store'
import { ChessTable } from '../ChessTable'
import { CARD_SCENARIOS, type CardScenario } from '../scene/harness'
import { roomBelow } from '../scene/Scene'

afterEach(() => useRewardStore.getState().reset())

const at = (name: CardScenario, index: number) => CARD_SCENARIOS[name].views.at(index)!
const TEXT = ptBR.events.chess

async function table(view: ChessView) {
  const sent: ActionPayload[] = []
  const ui = (v: ChessView) => <StrictMode><ChessTable view={v} names={['Ana', 'Bia']} botLevel="club" onAction={(a) => sent.push(a)} /></StrictMode>
  const utils = render(ui(view))
  await waitFor(() => expect(screen.queryByText('Preparando a mesa')).not.toBeInTheDocument())
  return { sent, user: userEvent.setup(), again: (v: ChessView) => utils.rerender(ui(v)) }
}
const hand = () => screen.getByRole('group', { name: 'Suas cartas de caos' })
const read = (name: string) => within(hand()).getByRole('button', { name: `Ler a carta ${name}` })

describe('my chaos cards on the table', () => {
  it('shows each with its figure and its short name, and the other side\'s as backs', async () => {
    await table(at('three_cards', 0))
    expect(within(hand()).getAllByRole('button', { name: /^Ler a carta/ }).map((b) => b.textContent)).toEqual(['Lava', 'Escudo', 'Metamorfose'])
    expect(read('Lava').querySelector('img')).toHaveAttribute('src', '/cards/chess/lava.webp')
    expect(screen.getByRole('img', { name: '1 carta na mão' })).toBeInTheDocument()
  })

  it('reads the whole rule on the other side\'s turn, and says why the card waits', async () => {
    const { user } = await table(at('three_cards', 1))
    await user.click(read('Escudo'))
    const rule = screen.getByRole('dialog', { name: 'Escudo' })
    expect(rule).toHaveTextContent(TEXT.shield.rule)
    expect(rule).toHaveTextContent('Carta comum')
    expect(rule).toHaveTextContent('A carta entra na sua vez, antes do lance')
    expect(within(rule).queryByRole('button', { name: 'Jogar' })).not.toBeInTheDocument()
  })

  it('plays a card from its rule, and the rule closes', async () => {
    const { user, sent } = await table(at('three_cards', 0))
    await user.click(read('Escudo'))
    await user.click(within(screen.getByRole('dialog', { name: 'Escudo' })).getByRole('button', { name: 'Jogar' }))
    expect(sent).toEqual([{ kind: 'play_card', index: 1 }])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('plays a card from its plaque', async () => {
    const { user, sent } = await table(at('three_cards', 0))
    await user.click(within(hand()).getByRole('button', { name: 'Jogar a carta Metamorfose' }))
    expect(sent).toEqual([{ kind: 'play_card', index: 2 }])
  })

  it('a card that waits is not played: the table says why', async () => {
    const { user, sent } = await table(at('three_cards', 3))
    const lava = within(hand()).getByRole('button', { name: 'Jogar a carta Lava' })
    expect(lava).toHaveAttribute('aria-disabled', 'true')
    await user.click(lava)
    expect(screen.getByText('Já há uma carta anunciada: uma de tabuleiro por vez')).toBeInTheDocument()
    expect(sent).toEqual([])
  })

  it('a second tap closes the rule, Escape too, and the focus goes back to the card', async () => {
    const { user } = await table(at('three_cards', 0))
    await user.click(read('Lava'))
    expect(read('Lava')).toHaveAttribute('aria-expanded', 'true')
    await user.click(read('Lava'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(read('Lava'))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(read('Lava')).toHaveFocus()
  })

  it('an open rule follows the turn: Jogar comes when the card can be played', async () => {
    const { user, again } = await table(at('three_cards', 1))
    await user.click(read('Escudo'))
    expect(screen.queryByRole('button', { name: 'Jogar' })).not.toBeInTheDocument()
    act(() => again(at('three_cards', 3)))
    expect(within(screen.getByRole('dialog', { name: 'Escudo' })).getByRole('button', { name: 'Jogar' })).toBeInTheDocument()
  })

  it('an open rule closes when its card is gone', async () => {
    const { user, again } = await table(at('three_cards', 0))
    await user.click(read('Lava'))
    act(() => again(at('bot_plays_shield', 0)))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    act(() => again(at('three_cards', 0))) // dealt again later: it does not open on its own
    expect(read('Lava')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('names an upgraded card, and its rule says what it gained', async () => {
    const view = at('three_cards', 0)
    const { user } = await table({ ...view, you: { ...view.you!, chaos_hand: ['chess.lava+', 'chess.shield', 'chess.metamorphosis'] } })
    await user.click(read('Lava+'))
    expect(screen.getByRole('dialog', { name: 'Lava+' })).toHaveTextContent(`${TEXT.lava.rule}Melhorada: ${TEXT.lava.up}`)
  })

  it('a legendary card says so', async () => {
    const { user } = await table(at('haste_second', 0))
    await user.click(read('Pressa'))
    expect(screen.getByRole('dialog', { name: 'Pressa' })).toHaveTextContent('Carta lendária')
  })
})

describe('the cartouche', () => {
  it('names the announced card and when it starts, and a tap reads its rule', async () => {
    const { user } = await table(at('lava_announced', -1))
    expect(screen.getByText('Anunciada: Lava')).toBeInTheDocument()
    expect(screen.getByText('Na sua próxima vez:')).toHaveTextContent('Na sua próxima vez: Lava')
    await user.click(screen.getByRole('button', { name: 'Ler a carta Lava' }))
    const rule = screen.getByRole('dialog', { name: 'Lava' })
    expect(rule).toHaveTextContent(TEXT.lava.rule)
    expect(within(rule).queryByRole('button', { name: 'Jogar' })).not.toBeInTheDocument()
  })

  it('counts the turns of the card at work', async () => {
    const view = at('walls_two_turns', -1)
    await table(view)
    expect(screen.getByText(`Muralha · ${view.cards[0]!.turns} turnos`)).toBeInTheDocument()
  })

  // Bug found while testing (24/12/2026): with four cards at work the line took two rows, and the tab under the
  // cartouche went over the other side's name (on the phone, with five, the line was cut).
  it('names in short the other cards at work when they are many', async () => {
    const view = at('three_cards', 0)
    const live = (id: string, turns: number) => ({ ...at('walls_two_turns', -1).cards[0]!, id: `chess.${id}`, turns, live: true })
    const cards = [live('wall', 1), live('coronation', 2), live('lava', 4)]
    const { again } = await table({ ...view, cards })
    expect(screen.getByText('E Coroação, 2 turnos; Lava, 4 turnos')).toBeInTheDocument()
    again({ ...view, cards: [...cards, live('ice', 3)] })
    expect(await screen.findByText('E Coroação 2, Lava 4, Gelo 3')).toBeInTheDocument()
  })

  // Bug found while testing (24/12/2026): on a common phone "Anunciada: Coroação" took two rows, and cut the rule
  // under it.
  it('gives the phone the length of the card\'s name, so it keeps to one row', async () => {
    await table(at('lava_announced', -1))
    expect(document.querySelector<HTMLElement>('.chess-chaos-name')!.style.getPropertyValue('--letters')).toBe(String('Anunciada: Lava'.length))
  })

  it('fits the longest word of a card\'s name in its rule', async () => {
    const { user } = await table(at('three_cards', 0))
    await user.click(read('Metamorfose'))
    expect(screen.getByRole('heading', { name: 'Metamorfose' }).style.getPropertyValue('--letters')).toBe('11')
  })

  it('leaves the personal cards out: they change nothing for both sides', async () => {
    const view = at('shield_two', -1)
    expect(view.cards.map((card) => card.id)).toEqual(['chess.shield'])
    await table(view)
    expect(screen.getByText('Sem caos no tabuleiro')).toBeInTheDocument()
    expect(screen.getByText(`Próxima carta no lance ${view.hand.next_deal}`)).toBeInTheDocument()
  })
})

describe('the room for my cards', () => {
  it('the board stands higher on a desktop when a row of cards goes under my plate', () => {
    expect(roomBelow(900, false)).toBe(128)
    expect(roomBelow(900, true)).toBeGreaterThan(150) // the plate, then plaques of 84 px
    expect(roomBelow(650, true)).toBeLessThan(roomBelow(900, true)) // lower plaques, of 62 px
  })

  it('a low window has no Jogar on the plaque: the rule plays the card', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-height: 760px)', addEventListener: () => {}, removeEventListener: () => {},
    }))
    try {
      const { user, sent } = await table(at('three_cards', 0))
      expect(within(hand()).queryByRole('button', { name: 'Jogar a carta Escudo' })).not.toBeInTheDocument()
      await user.click(read('Escudo'))
      await user.click(screen.getByRole('button', { name: 'Jogar' }))
      expect(sent).toEqual([{ kind: 'play_card', index: 1 }])
    } finally { vi.unstubAllGlobals() }
  })
})
