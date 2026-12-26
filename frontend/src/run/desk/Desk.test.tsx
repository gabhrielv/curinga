import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../../design/motion'
import type { RunAction, RunStop, RunView } from '../../net/protocol'
import fixtures from '../dev/fixtures.json'
import { Desk } from './Desk'

vi.mock('../art', async (original) => {
  const art = await original<typeof import('../art')>()
  return { ...art, loadArt: async (creditor: string) => ({ desk: `desk-${creditor}`, page: 'p', left: null, cover: 'c', emblem: 'e', pen: 'n' }) }
})

const views = fixtures.views as unknown as Record<string, RunView>
const map = views.map!
const desk = (changes: Partial<RunView>, of = map) => ({ ...of, ...changes }) as RunView
const deals = (count: number) => Array.from({ length: count }, (_, i) => ({
  uid: i + 1, benefit: fixtures.catalog.benefits[i]!.id, price: i ? null : 'loss_1500', style: i === 1 ? 'cash' : null, bought: false, off: i === 2, break_cost: 0,
}))

const acted = vi.fn<(action: RunAction) => void>()
type Props = Partial<Parameters<typeof Desk>[0]>
const at = (view: RunView, props: Props = {}) => <Desk view={view} onAct={acted} busy={false} {...props} />
async function show(view: RunView, props: Props = {}) {
  const shown = render(at(view, props))
  await screen.findByRole('list', { name: /Mapa do ato/, hidden: true })
  return shown
}
const GAMES: Record<string, string> = { blackjack: '21', poker: 'poker', chess: 'xadrez' }

beforeEach(() => { setUserReducedMotion(true); acted.mockClear() })
afterEach(() => setUserReducedMotion(null))

describe('the map', () => {
  it('has a button for every stop, with its whole name and whether I can go', async () => {
    await show(map)
    const named: Record<RunStop['kind'], (stop: RunStop) => string> = {
      fight: (s) => `Luta de ${GAMES[s.game!]}`, elite: (s) => `Elite de ${GAMES[s.game!]}`, shop: () => 'Loja', rest: () => 'Descanso',
      event: () => 'Evento desconhecido', boss: () => 'Boss: O Crupiê de Ferro',
    }
    for (const stop of map.map) {
      const where = stop.kind === 'boss' ? 'no topo' : `andar ${stop.floor}`
      const can = map.open.includes(stop.id) ? ', dá para ir' : ''
      expect(screen.getAllByRole('button', { name: `${named[stop.kind](stop)}, ${where}${can}` }).length).toBeGreaterThan(0)
    }
    expect(screen.getAllByRole('button', { name: /dá para ir$/ })).toHaveLength(map.open.length)
  })

  it('reads as a list, floor by floor, from the first to the boss', async () => {
    await show(map)
    const floors = within(screen.getByRole('list', { name: 'Mapa do ato 1' })).getAllByRole('listitem')
    expect(floors.map((floor) => floor.getAttribute('aria-label'))).toEqual(
      [...Array.from({ length: 8 }, (_, i) => `Andar ${i + 1}`), 'No topo'])
    for (const [i, floor] of floors.entries()) {
      expect(within(floor).getAllByRole('button')).toHaveLength(map.map.filter((stop) => stop.floor === i + 1).length)
    }
  })

  it('goes to an open stop, once I say so on its slip', async () => {
    const me = userEvent.setup()
    await show(map)
    await me.click(screen.getAllByRole('button', { name: /dá para ir$/ })[0]!)
    const slip = await screen.findByRole('dialog', { name: 'Xadrez contra a Aprendiz' })
    expect(slip).toHaveTextContent('IA iniciante: erra bastante.')
    expect(slip).toHaveTextContent('Vencer: completa a régua e paga de 4.000 a 6.000 Fichas.')
    expect(slip).toHaveTextContent('Perder: soma 15.000 à dívida.')
    expect(acted).not.toHaveBeenCalled()
    await me.click(within(slip).getByRole('button', { name: 'Jogar' }))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'go', stop: '1-0' }))
  })

  it('says what a stop out of reach is, and never sends me there', async () => {
    const me = userEvent.setup()
    await show(map)
    for (const stop of map.map.filter((s) => !map.open.includes(s.id)).slice(0, 6)) {
      await me.click(document.querySelector(`[data-stop="${stop.id}"]`)!)
      const slip = await screen.findByRole('dialog')
      expect(within(slip).getAllByRole('button')).toHaveLength(1)
      await me.click(within(slip).getByRole('button', { name: 'Voltar' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    expect(acted).not.toHaveBeenCalled()
  })

  // Bug found by a run played in the browser (25/12/2026): a stop touched while the server was still answering to the one I
  // had gone to kept its slip on the desk, under the whole fight, and there it was afterwards with nothing left but "Voltar".
  it('puts away the slip of a stop once I am somewhere else', async () => {
    const me = userEvent.setup()
    const { rerender } = await show(map)
    await me.click(screen.getAllByRole('button', { name: /dá para ir$/ })[1]!)
    await screen.findByRole('dialog')
    rerender(at(desk({ path: ['1-0'], open: [], phase: 'fight' })))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    rerender(at(desk({ path: ['1-0'], open: ['2-0'] })))
    await waitFor(() => expect(screen.getAllByRole('button', { name: /dá para ir$/ })).toHaveLength(1))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('lays the boss on the desk in his own folder, and asks for my life', async () => {
    const me = userEvent.setup()
    const boss = map.map.at(-1)!
    const last = map.map.find((stop) => stop.to.includes(boss.id))!
    await show(desk({ path: [last.id], open: [boss.id] }))
    await me.click(screen.getByRole('button', { name: 'Boss: O Crupiê de Ferro, no topo, dá para ir' }))
    const folder = await screen.findByRole('dialog', { name: 'O Crupiê de Ferro' })
    expect(folder).toHaveClass('folder')
    expect(folder).toHaveTextContent('Vencer apaga a dívida. Perder acaba a run.')
    await me.click(within(folder).getByRole('button', { name: 'Apostar a vida' }))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'go', stop: boss.id }))
  })

  it('names an event read through the Lupa, and the shortcut that takes me off the ways', async () => {
    const me = userEvent.setup()
    const apart = map.map.flatMap((stop) => map.map.filter((from) => from.floor === stop.floor - 1 && !from.to.includes(stop.id)).map((from) => ({ from, event: stop })))
    const { from, event } = apart.find((pair) => pair.event.kind === 'event')!
    const seen = map.map.map((stop) => (stop.id === event.id ? { ...stop, event: 'dice' } : stop))
    await show(desk({ map: seen, path: [from.id], open: [...from.to, event.id] }))
    await me.click(document.querySelector(`[data-stop="${event.id}"]`)!)
    const slip = await screen.findByRole('dialog', { name: 'A mesa de dados' })
    expect(slip).toHaveTextContent('você gasta o Atalho deste ato')
  })

  it('marks what I crossed: won, lost, and where I am', async () => {
    await show(desk({ path: ['1-2', '2-2', '3-2'], lost: ['2-2'], open: ['4-3'] }))
    const label = (id: string) => document.querySelector(`[data-stop="${id}"]`)!.getAttribute('aria-label')
    expect(label('1-2')).toMatch(/, já passou$/)
    expect(label('2-2')).toMatch(/, perdida$/)
    expect(label('3-2')).toMatch(/, você está aqui$/)
  })

  it('walks to the stop when the run goes on, and only then turns the page', async () => {
    const { rerender } = await show(map)
    rerender(at(desk({ path: ['1-0'], open: [], phase: 'fight', debt: 500 })))
    await waitFor(() => expect(document.querySelector('[data-stop="1-0"]')).toHaveAttribute('data-state', 'here'))
    expect(screen.getByText('500')).toBeInTheDocument()
  })
})

describe('the page', () => {
  it('writes a debt of zero as "nada", and any other beside its limit', async () => {
    const { rerender } = await show(map)
    expect(screen.getByText('Você deve à Casa')).toBeInTheDocument()
    expect(screen.getByTestId('debt')).toHaveTextContent(/^nada$/)
    expect(screen.getByText('Ato 1').parentElement).toHaveTextContent('Ato 1 · limite 55.000')
    expect(screen.getByLabelText('5.000 Fichas')).toBeInTheDocument()
    rerender(at(desk({ debt: 41_200 })))
    await waitFor(() => expect(screen.getByTestId('debt')).toHaveTextContent(/^41\.200$/))
  })

  it('has a seal on the desk for each deal, twelve at O Agiota\'s', async () => {
    await show(desk({ creditor: 'agiota', slots: null, used: 12, deals: deals(12) }))
    expect(screen.getByText('Você deve ao Agiota')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Acordo: / })).toHaveLength(12)
  })
})

describe('the blessing', () => {
  it.each([[/^Um acordo de cortesia/, 0], [/^10\.000 Fichas/, 1], [/^Crédito maior/, 2]])('%s is sent as choice %i', async (name, index) => {
    const me = userEvent.setup()
    await show(views.blessing!)
    const paper = await screen.findByRole('dialog', { name: 'Para começar' })
    await me.click(within(paper).getByRole('button', { name }))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'bless', index }))
  })

  it('comes back to the desk when the server did not take it', async () => {
    const me = userEvent.setup()
    const { rerender } = await show(views.blessing!)
    acted.mockImplementationOnce(() => rerender(at(views.blessing!, { busy: true })))
    await me.click(await screen.findByRole('button', { name: /^Crédito maior/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    rerender(at(views.blessing!))
    expect(await screen.findByRole('dialog', { name: 'Para começar' })).toBeInTheDocument()
  })
})

describe('a run that begins', () => {
  it('opens the ledger, then offers the courtesy', async () => {
    await show(views.blessing!, { opening: true })
    expect(await screen.findByRole('dialog', { name: 'Para começar' })).toBeInTheDocument()
  })

  it('shows what the Infinito drew before anything else', async () => {
    const me = userEvent.setup()
    await show(desk({ ascension: 10, infinite: 2, changes: ['a1', 'a10', 'limit', 'no_styles'] }, views.blessing), { opening: true })
    const drawn = await screen.findByRole('dialog', { name: 'Infinito 2' })
    expect(within(drawn).getAllByRole('listitem').map((line) => line.textContent)).toEqual(
      ['O limite da dívida cai 3.000.', 'O descanso não vende estilos.'])
    await me.click(await within(drawn).findByRole('button', { name: 'Aceitar' }))
    expect(await screen.findByRole('dialog', { name: 'Para começar' })).toBeInTheDocument()
    expect(acted).not.toHaveBeenCalled()
  })
})

describe('the ledger\'s own pause', () => {
  const opened = async (props: Props = {}) => {
    const me = userEvent.setup()
    await show(desk({ ascension: 2, changes: ['a1', 'a2'], deals: deals(3), used: 3, path: ['1-0'], waiting: ['two_free'] }), props)
    await me.click(screen.getByRole('button', { name: 'Pausa da run' }))
    return { me, menu: await screen.findByRole('dialog', { name: 'A run' }) }
  }

  it('says where I am and what I have', async () => {
    const { me, menu } = await opened()
    expect(menu).toHaveTextContent('Ato 1, andar 1')
    await me.click(within(menu).getByRole('button', { name: /Meus acordos.*3 de 5/ }))
    const mine = await screen.findByRole('dialog', { name: 'Meus acordos' })
    expect(mine).toHaveTextContent('Em troca: perder soma mais 1.500 à dívida.')
    expect(mine).toHaveTextContent('À vista: cada vitória abate mais 2.000.')
    expect(mine).toHaveTextContent('Desligado neste ato')
  })

  it('reads the rules of this run, and what is waiting', async () => {
    const { me, menu } = await opened()
    await me.click(within(menu).getByRole('button', { name: /Regras desta run/ }))
    const rules = await screen.findByRole('dialog', { name: 'Regras desta run' })
    expect(rules).toHaveTextContent('As elites têm 1 carta a mais.')
    expect(rules).toHaveTextContent('A próxima luta dá 2 pedidos de graça.')
  })

  it('leaves the run as it is', async () => {
    const onLeave = vi.fn()
    const { me, menu } = await opened({ onLeave })
    await me.click(within(menu).getByRole('button', { name: 'Guardar e sair' }))
    await waitFor(() => expect(onLeave).toHaveBeenCalledOnce())
  })

  it('asks once more before giving the run up', async () => {
    const onAbandon = vi.fn()
    const { me, menu } = await opened({ onAbandon })
    await me.click(within(menu).getByRole('button', { name: 'Abandonar a run' }))
    const sure = await screen.findByRole('dialog', { name: 'Abandonar a run?' })
    expect(onAbandon).not.toHaveBeenCalled()
    await me.click(within(sure).getByRole('button', { name: 'Voltar' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Abandonar a run?' })).toBeNull())
    await me.click(within(menu).getByRole('button', { name: 'Abandonar a run' }))
    await me.click(within(await screen.findByRole('dialog', { name: 'Abandonar a run?' })).getByRole('button', { name: 'Abandonar' }))
    await waitFor(() => expect(onAbandon).toHaveBeenCalledOnce())
  })

  it('Escape steps back one paper at a time, and gives the focus back', async () => {
    const { me, menu } = await opened()
    const line = within(menu).getByRole('button', { name: /Meus acordos/ })
    await me.click(line)
    await screen.findByRole('dialog', { name: 'Meus acordos' })
    await me.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Meus acordos' })).toBeNull())
    expect(screen.getByRole('dialog', { name: 'A run' })).toBeInTheDocument()
    await waitFor(() => expect(line).toHaveFocus())
    await me.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pausa da run' })).toHaveFocus())
  })

  it('keeps the focus on the paper', async () => {
    const { me, menu } = await opened()
    const buttons = within(menu).getAllByRole('button')
    buttons.at(-1)!.focus()
    await me.tab()
    expect(buttons[0]).toHaveFocus()
    await me.tab({ shift: true })
    expect(buttons.at(-1)).toHaveFocus()
  })
})

describe('beside a table', () => {
  const at11 = desk({ path: ['1-0'], open: [], phase: 'fight' })

  it('says when everything has been told, so the table may open', async () => {
    const onTold = vi.fn()
    const { rerender } = await show(map, { onTold })
    expect(onTold).toHaveBeenLastCalledWith(map)
    rerender(at(at11, { onTold }))
    expect(onTold).not.toHaveBeenCalledWith(at11)
    await waitFor(() => expect(onTold).toHaveBeenLastCalledWith(at11))
    expect(document.querySelector('[data-stop="1-0"]')).toHaveAttribute('data-state', 'here')
  })

  it('waits for the ledger to open and for a paper to be read', async () => {
    const me = userEvent.setup(), onTold = vi.fn()
    const drawn = { stop: 'boss', result: 'draw', asked: 1, steps: 4, debt: 0, after: 0, fichas: 0, lines: [] }
    const before = desk({ settled: drawn } as Partial<RunView>, at11), after = structuredClone(before)
    const { rerender } = await show(before, { onTold })
    onTold.mockClear()
    // the same draw twice: only the table I come from says there is something to tell
    rerender(at(after, { onTold, from: before }))
    const account = await screen.findByRole('dialog', { name: 'Empate' })
    expect(onTold).not.toHaveBeenCalled()
    const back = within(account).getByRole('button')
    await waitFor(() => expect(back).toBeEnabled())
    await me.click(back)
    await waitFor(() => expect(onTold).toHaveBeenCalledWith(after))
  })
})

it('lays the page\'s own paper on the map, once the courtesy was taken', async () => {
  const offer = <p>Esta run fica neste navegador</p>
  const { rerender } = await show(views.blessing!, { offer })
  expect(await screen.findByRole('dialog', { name: 'Para começar' })).toBeInTheDocument()
  expect(screen.queryByText('Esta run fica neste navegador')).toBeNull()
  rerender(at(map, { offer }))
  expect(await screen.findByText('Esta run fica neste navegador')).toBeInTheDocument()
  rerender(at(map))
  expect(screen.queryByText('Esta run fica neste navegador')).toBeNull()
})
