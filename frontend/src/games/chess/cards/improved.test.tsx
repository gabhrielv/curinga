import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../../../i18n'
import en from '../../../i18n/en.json'
import ptBR from '../../../i18n/pt-BR.json'
import type { ChessView } from '../../../net/protocol'
import { useRewardStore } from '../../../rewards/store'
import { chaosNotes, noteWords } from '../book'
import { ChessTable } from '../ChessTable'
import { CARD_SCENARIOS, type CardScenario } from '../scene/harness'
import { squareLabel } from '../squares'
import { STAGE_SECONDS } from './common'

/** A run may improve a chaos card. The server says so beside the card's own id, and the table must say it
 * wherever it names the card: the same name with a "+", and what it does now, not what it did before. */

afterEach(() => { useRewardStore.getState().reset(); vi.useRealTimers() })

const at = (name: CardScenario, index: number) => CARD_SCENARIOS[name].views.at(index)!
const TEXT = ptBR.events.chess
const pt = i18n.getFixedT('pt-BR')

async function table(view: ChessView) {
  const ui = (v: ChessView) => <StrictMode><ChessTable view={v} names={['Ana', 'Bia']} botLevel="strong" onAction={() => {}} /></StrictMode>
  const utils = render(ui(view))
  await waitFor(() => expect(screen.queryByText('Preparando a mesa')).not.toBeInTheDocument())
  return { user: userEvent.setup(), again: (v: ChessView) => utils.rerender(ui(v)) }
}
const cartouche = () => document.querySelector('.chess-chaos')!

describe('an improved card in chess', () => {
  it('is named with its "+" while it is announced and while it acts, and its rule says what it gained', async () => {
    const { user, again } = await table(at('plus_lava', 1))
    expect(screen.getByText('Anunciada: Lava+')).toBeInTheDocument()
    expect(screen.getByText('Na sua próxima vez:')).toHaveTextContent('Na sua próxima vez: Lava+')
    again(at('plus_lava', -1))
    expect(await screen.findByText('Lava+ · 4 turnos')).toBeInTheDocument()
    expect(cartouche()).toHaveTextContent(TEXT.lava.line)
    await user.click(screen.getByRole('button', { name: 'Ler a carta Lava+' }))
    const rule = screen.getByRole('dialog', { name: 'Lava+' })
    expect(rule).toHaveTextContent(TEXT.lava.rule)
    expect(within(rule).getByText('Melhorada: 6 casas em vez de 4.')).toBeInTheDocument()
  })

  it('a card as it came says nothing of an improvement', async () => {
    const { user } = await table(at('lava_live', -1))
    await user.click(screen.getByRole('button', { name: 'Ler a carta Lava' }))
    expect(screen.getByRole('dialog', { name: 'Lava' })).not.toHaveTextContent('Melhorada')
  })

  it('says what it does now, never the old number', async () => {
    const mine = await table(at('plus_coronation', 1))
    expect(cartouche()).toHaveTextContent('Peões promovem na 5ª fileira (pretas, na 4ª)')
    mine.again(at('plus_shield_theirs', 1))
    vi.useFakeTimers()
    mine.again(at('plus_shield_theirs', 2))
    act(() => { vi.advanceTimersByTime(50) })
    expect(cartouche()).toHaveTextContent(/Bot forte: Escudo\+/i)
    expect(cartouche()).toHaveTextContent('A peça que mover fica a salvo por 3 respostas')
  })

  it("the other side's stands before me with its \"+\"", async () => {
    const { again } = await table(at('plus_shield_theirs', 1))
    vi.useFakeTimers()
    again(at('plus_shield_theirs', 2))
    expect(screen.getByRole('button', { name: /^Bot forte joga Escudo\+\. A peça que mover fica a salvo por 3 respostas/i })).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(STAGE_SECONDS * 1000 + 50) })
  })

  it('is marked on its player\'s plate, and a tap reads it', async () => {
    const { user } = await table(at('plus_shield', 2))
    await user.click(screen.getByRole('button', { name: 'Ler a carta Escudo+, em jogo por 3 turnos' }))
    expect(screen.getByRole('dialog', { name: 'Escudo+' })).toHaveTextContent('Melhorada: vale por 3 respostas.')
  })

  it('is written in the book, and said on the squares it covers', () => {
    const view = at('plus_wall', 3), [note] = chaosNotes(view)
    expect(noteWords(pt, view, note!.play).text).toBe('Muralha+')
    expect(squareLabel(view, 'c4', pt)).toBe('c4, vazia, Muralha+ por mais 2 turnos')
  })

  it('a second move that may capture says so', async () => {
    const { again } = await table(at('plus_haste', 2))
    expect(cartouche()).toHaveTextContent('Mais um lance')
    expect(cartouche()).toHaveTextContent('Pode capturar, mas sem dar xeque; ou encerre a vez')
    again(at('haste_second', -1))
    await waitFor(() => expect(cartouche()).toHaveTextContent('Sem captura nem xeque, ou encerre a vez'))
  })

  it('offers one change more, under its own name', async () => {
    await table(at('plus_metamorphosis', 1))
    expect(within(screen.getByRole('radiogroup', { name: 'Transformações oferecidas' })).getAllByRole('radio')).toHaveLength(4)
    expect(cartouche()).toHaveTextContent('Metamorfose+')
  })
})

/** What a line of text says that an improvement changes: a number, a rank, or what may not be done. */
describe.each([['pt-BR', ptBR], ['en', en]] as const)('the lines of an improved card in %s', (_locale, texts) => {
  const cards = texts.events.chess as unknown as Record<string, Record<string, string>>
  it('fit the cartouche, like the others', () => {
    for (const [name, words] of Object.entries(cards)) if (words.line_up) expect(words.line_up.length, name).toBeLessThanOrEqual(52)
  })
})
