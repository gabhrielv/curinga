import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ErrorInfo } from '../../../net/errors'
import type { ActionPayload, ChessCardsView } from '../../../net/protocol'
import { useRewardStore } from '../../../rewards/store'
import { ChessTable, type ChessTableProps } from '../ChessTable'
import { CARD_SCENARIOS, type CardScenario } from '../scene/harness'
import { STAGE_SECONDS } from './common'

afterEach(() => { useRewardStore.getState().reset(); vi.useRealTimers() })

const at = (name: CardScenario, index: number) => CARD_SCENARIOS[name].views.at(index)!

async function table(view: ChessCardsView, props: Partial<ChessTableProps> = {}) {
  const sent: ActionPayload[] = []
  const ui = (v: ChessCardsView, p: Partial<ChessTableProps>) => (
    <StrictMode><ChessTable view={v} names={['Ana', 'Bia']} botLevel="strong" onAction={(a) => sent.push(a)} {...props} {...p} /></StrictMode>
  )
  const utils = render(ui(view, {}))
  await waitFor(() => expect(screen.queryByText('Preparando a mesa')).not.toBeInTheDocument())
  return { sent, user: userEvent.setup(), again: (v: ChessCardsView, p: Partial<ChessTableProps> = {}) => utils.rerender(ui(v, p)) }
}
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const square = (name: string | RegExp) => screen.getByRole('gridcell', { name })
const play = (card: string) => button(`Jogar a carta ${card}`)
const row = (card: string) => screen.getByRole('group', { name: `Escolher onde jogar ${card}` })
const cartouche = () => document.querySelector('.chess-chaos')!

describe('choosing the squares of a card', () => {
  it('opens on the board with the suggestion marked, and Confirmar plays it', async () => {
    const { sent, user } = await table(at('three_cards', 0))
    await user.click(play('Lava'))
    expect(sent).toEqual([])
    expect(within(row('Lava')).getByText('4 de 4')).toBeInTheDocument()
    expect(square('b5, vazia, escolhida')).toBeInTheDocument()
    expect(square('h6, vazia, pode ser escolhida')).toBeInTheDocument()
    expect(cartouche()).toHaveTextContent('Escolha 4 casas livres, longe dos reis')
    await user.click(button('Confirmar'))
    expect(sent).toEqual([{ kind: 'play_card', index: 0, squares: ['b5', 'e5', 'b4', 'e4'] }])
    expect(screen.queryByRole('button', { name: 'Confirmar' })).not.toBeInTheDocument()
  })

  it('takes squares out and in; Confirmar waits for the last one', async () => {
    const { sent, user } = await table(at('three_cards', 0))
    await user.click(play('Lava'))
    await user.click(square('b5, vazia, escolhida'))
    expect(within(row('Lava')).getByText('3 de 4')).toBeInTheDocument()
    expect(button('Confirmar')).toHaveAttribute('aria-disabled', 'true')
    await user.click(button('Confirmar'))
    expect(sent).toEqual([])
    await user.click(square('h6, vazia, pode ser escolhida'))
    await user.click(button('Confirmar'))
    expect(sent).toEqual([{ kind: 'play_card', index: 0, squares: ['e5', 'b4', 'e4', 'h6'] }])
  })

  it('chooses with the keyboard alone: arrows between the squares, Enter to take one out and put another in', async () => {
    const { sent, user } = await table(at('three_cards', 0))
    play('Lava').focus()
    await user.keyboard('{Enter}')
    square(/^e4, /).focus()
    await user.keyboard('{Enter}{ArrowUp}{ArrowRight}')
    expect(document.activeElement).toHaveAttribute('data-square', 'f5')
    await user.keyboard('{Enter}')
    button('Confirmar').focus()
    await user.keyboard('{Enter}')
    expect(sent).toEqual([{ kind: 'play_card', index: 0, squares: ['b5', 'e5', 'b4', 'f5'] }])
  })

  it('no piece moves while I choose', async () => {
    const { sent, user } = await table(at('three_cards', 0))
    await user.click(play('Lava'))
    await user.click(square('g2, peão branco'))
    expect(square('g2, peão branco')).toHaveAttribute('aria-selected', 'false')
    await user.click(square(/^g4, vazia/))
    expect(sent).toEqual([])
  })

  it('a full choice of my own says to take a square out first', async () => {
    const { user } = await table(at('three_cards', 0))
    await user.click(play('Lava'))
    for (const name of ['h6', 'g6', 'h5', 'g5', 'h4']) await user.click(square(new RegExp(`^${name}, vazia`)))
    expect(screen.getByText('Tire uma casa marcada antes de pôr outra')).toBeInTheDocument()
    expect(square('h6, vazia, escolhida')).toBeInTheDocument()
  })

  it('Cancelar and Escape give the card back, and the focus with it', async () => {
    const { sent, user } = await table(at('three_cards', 0))
    await user.click(play('Lava'))
    await user.click(button('Cancelar'))
    expect(square('h6, vazia')).toBeInTheDocument()
    expect(play('Lava')).toHaveFocus()
    await user.click(play('Lava'))
    await user.keyboard('{Escape}')
    expect(play('Lava')).toHaveFocus()
    expect(sent).toEqual([])
  })

  it('names the pieces of a pair, one of mine and one of theirs', async () => {
    const { sent, user } = await table(at('swap_announced', 0))
    await user.click(play('Troca de papéis'))
    expect(row('Troca de papéis')).toHaveTextContent('cavalo c3 e torre a8')
    await user.click(square(/^c6, cavalo preto/))
    expect(row('Troca de papéis')).toHaveTextContent('cavalo c6 e …')
    await user.click(square(/^a1, torre branca/))
    await user.click(button('Confirmar'))
    expect(sent).toEqual([{ kind: 'play_card', index: 0, squares: ['c6', 'a1'] }])
  })

  it('stops when the turn goes, or the card does', async () => {
    const { user, again } = await table(at('three_cards', 0))
    await user.click(play('Lava'))
    again(at('three_cards', 1)) // the clock moved for me, or the other side took over
    expect(screen.queryByRole('button', { name: 'Confirmar' })).not.toBeInTheDocument()
    again(at('three_cards', 0))
    expect(screen.queryByRole('button', { name: 'Confirmar' })).not.toBeInTheDocument()
  })

  it('in checkmate says which card saves me, and that is the one to play', async () => {
    const { sent, user } = await table(at('walls_save_mate', 1))
    expect(cartouche()).toHaveTextContent('Só a Muralha salva')
    expect(cartouche()).toHaveTextContent('Um muro entre o rei e o ataque')
    await user.click(play('Muralha'))
    await user.click(button('Confirmar'))
    const [action] = sent as { kind: string; squares: string[] }[]
    expect(action!.squares).toContain('f1')
  })
})

describe('a card answers once', () => {
  it('a double tap plays one card, not the next one too', async () => {
    const { sent, user, again } = await table(at('three_cards', 0))
    await user.dblClick(play('Escudo'))
    expect(sent).toEqual([{ kind: 'play_card', index: 1 }])
    again({ ...at('three_cards', 0) }) // the server's answer frees the hand
    await user.click(play('Metamorfose'))
    expect(sent).toHaveLength(2)
  })

  it('a refusal, or a connection that came back, frees the hand too', async () => {
    const { sent, user, again } = await table(at('three_cards', 0))
    const refused: ErrorInfo = { code: 'ILLEGAL_ACTION', message: 'no' }
    await user.click(play('Escudo'))
    again(at('three_cards', 0), { refused })
    await user.click(play('Escudo'))
    expect(sent).toHaveLength(2)
    again(at('three_cards', 0), { refused, reconnecting: true })
    again(at('three_cards', 0), { refused, reconnecting: false })
    await user.click(play('Escudo'))
    expect(sent).toHaveLength(3)
  })
})

describe('what a card offers', () => {
  it('three plaques; a tap shows the new piece where it stands, and Confirmar takes it', async () => {
    const view = at('offers', 1), [first] = view.you!.offers
    const { sent, user } = await table(view)
    const plaques = within(screen.getByRole('radiogroup', { name: 'Transformações oferecidas' })).getAllByRole('radio')
    expect(plaques).toHaveLength(3)
    expect(cartouche()).toHaveTextContent('Metamorfose')
    expect(cartouche()).toHaveTextContent('Escolha uma das transformações')
    expect(button('Confirmar')).toHaveAttribute('aria-disabled', 'true')
    await user.click(plaques[0]!)
    expect(plaques[0]).toBeChecked()
    expect(plaques[0]).toHaveAccessibleName(new RegExp(`${first!.square} vira .* (por \\d turnos?|para sempre)$`))
    expect(square(new RegExp(`^${first!.square}, .*escolhida$`))).toBeInTheDocument()
    await user.click(button('Confirmar'))
    expect(sent).toEqual([{ kind: 'choose', index: 0 }])
  })

  it('a tap on an offered piece takes its plaque too; there is no way back out', async () => {
    const view = at('offers', 1), last = view.you!.offers.at(-1)!
    const { user } = await table(view)
    await user.click(square(new RegExp(`^${last.square}, `)))
    expect(screen.getAllByRole('radio').findIndex((r) => r.getAttribute('aria-checked') === 'true')).toBe(view.you!.offers.findIndex((o) => o.square === last.square))
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Voltar lance' })).not.toBeInTheDocument()
  })
})

describe('one more move', () => {
  it('says so, and lets me end my turn instead', async () => {
    const { sent, user } = await table(at('haste_second', 2))
    expect(cartouche()).toHaveTextContent('Mais um lance')
    await user.click(button('Encerrar a vez'))
    expect(sent).toEqual([{ kind: 'end_turn' }])
  })

  it('has no such button on any other turn', async () => {
    await table(at('haste_second', 1))
    expect(screen.queryByRole('button', { name: 'Encerrar a vez' })).not.toBeInTheDocument()
  })
})

describe("the other side's card", () => {
  const stage = (card: string) => screen.queryByRole('button', { name: new RegExp(`^Bot forte joga ${card}`, 'i') })

  it('stands before me about two seconds, and the cartouche says who played it', async () => {
    const { again } = await table(at('bot_plays_shield', 1))
    vi.useFakeTimers()
    again(at('bot_plays_shield', 2))
    expect(stage('Escudo')).toBeInTheDocument()
    // the cartouche is the status a screen reader hears, so it says the card while it still stands
    expect(cartouche()).toHaveTextContent(/Bot forte: Escudo/i)
    act(() => { vi.advanceTimersByTime(STAGE_SECONDS * 1000 + 50) })
    expect(stage('Escudo')).not.toBeInTheDocument()
    expect(cartouche()).toHaveTextContent(/Bot forte: Escudo/i)
    act(() => { vi.advanceTimersByTime(4000) })
    expect(cartouche()).not.toHaveTextContent(/Escudo/)
  })

  it('a tap goes on at once', async () => {
    const { user, again } = await table(at('bot_plays_shield', 1))
    again(at('bot_plays_shield', 2))
    await user.click(stage('Escudo')!)
    expect(stage('Escudo')).not.toBeInTheDocument()
  })

  it('two in one turn stand one after the other', async () => {
    const { user, again } = await table(at('two_plays_one_turn', 1))
    again(at('two_plays_one_turn', 3))
    expect(stage('Muralha')).toBeInTheDocument()
    expect(stage('Escudo')).not.toBeInTheDocument()
    await user.click(stage('Muralha')!)
    expect(stage('Escudo')).toBeInTheDocument()
  })

  it('my own card and the one the table draws never stand there, nor does one from before I came', async () => {
    const mine = await table(at('shield_two', 0))
    mine.again(at('shield_two', 1))
    expect(document.querySelector('.chess-stage-card')).toBeNull()
    expect(cartouche()).toHaveTextContent('Você: Escudo')
    mine.again(at('drawn_by_the_table', 1))
    mine.again(at('drawn_by_the_table', 2))
    expect(document.querySelector('.chess-stage-card')).toBeNull()
  })

  it('nothing stands when I open the table on a match under way', async () => {
    await table(at('bot_plays_shield', 2))
    expect(document.querySelector('.chess-stage-card')).toBeNull()
  })
})

describe('the personal cards at work', () => {
  it('are marked on the plate of their player, with the turns left, and a tap reads the rule', async () => {
    const { user } = await table(at('shield_two', 2))
    const mine = screen.getByRole('group', { name: 'Suas cartas em jogo' })
    const left = at('shield_two', 2).cards[0]!.turns!
    await user.click(within(mine).getByRole('button', { name: `Ler a carta Escudo, em jogo por ${left} turnos` }))
    expect(screen.getByRole('dialog', { name: 'Escudo' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Cartas do adversário em jogo' })).not.toBeInTheDocument()
  })

  it('one that waits for something else has no number', async () => {
    await table(at('mutation_waits', 1))
    expect(within(screen.getByRole('group', { name: 'Suas cartas em jogo' })).getByRole('button', { name: 'Ler a carta Mutação' })).toBeInTheDocument()
  })

  it('a board card is not one of them', async () => {
    await table(at('lava_live', 3))
    expect(screen.queryByRole('group', { name: 'Suas cartas em jogo' })).not.toBeInTheDocument()
  })
})

describe('a piece that is something else for a time', () => {
  it('says what it goes back to, and when, at a tap', async () => {
    const { user, again } = await table(at('new_pieces', 8))
    await user.click(square(/^b3/)) // my Chanceler, a rook for good
    expect(cartouche()).toHaveTextContent('Chanceler')
    expect(cartouche()).toHaveTextContent('Volta a ser torre em 1 turno')
    await user.click(square(/^d6/)) // the other side's Arcebispo
    expect(cartouche()).toHaveTextContent('Volta a ser bispo em 3 turnos')
    again(at('new_pieces', 9)) // it is still there, one turn later
    expect(cartouche()).toHaveTextContent('Volta a ser bispo em 2 turnos')
    again(at('new_pieces', 10)) // it moved away: the square has nothing more to say
    expect(cartouche()).not.toHaveTextContent('Volta a ser')
  })

  it('has nothing to say of a piece that is what it is', async () => {
    const { user } = await table(at('new_pieces', 8))
    await user.click(square(/^c3/))
    expect(cartouche()).not.toHaveTextContent('Volta a ser')
  })

  it('goes quiet after a moment', async () => {
    const { user } = await table(at('new_pieces', 8))
    await user.click(square(/^b3/))
    await waitFor(() => expect(cartouche()).not.toHaveTextContent('Volta a ser'), { timeout: 4500 })
  })
})

describe('what a card adds to a promotion', () => {
  it('offers the Amazona first, then the usual four, and sends the one picked', async () => {
    const { sent, user } = await table(at('mutation_promotes', 1))
    await user.click(square(/^a7, /))
    await user.click(square(/^a8, /))
    const sheet = screen.getByRole('dialog', { name: 'Promover o peão a' })
    expect(within(sheet).getAllByRole('button').map((b) => b.lastElementChild?.textContent ?? b.textContent)).toEqual(['Amazona', 'Dama', 'Torre', 'Bispo', 'Cavalo', 'Cancelar'])
    await user.click(within(sheet).getByRole('button', { name: 'Amazona' }))
    expect(sent).toEqual([{ kind: 'move', from: 'a7', to: 'a8', promotion: 'z' }])
  })
})
