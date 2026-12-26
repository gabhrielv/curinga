import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../../../design/motion'
import { story } from '../../dev/stories'
import { button, debt, money, paper, play, still } from './testkit'

vi.mock('../../art', async (original) => (await import('./pictures')).withoutPictures(original))
still()

const cover = (name: string) => screen.findByRole('heading', { level: 1, name })
/** What the closed ledger lists. */
const list = () => Object.fromEntries(screen.getAllByRole('term').map((term) => [term.textContent, term.nextElementSibling!.textContent]))

describe('a boss beaten', () => {
  it('stamps QUITADO, writes "nada", and offers my share', async () => {
    await play(story('paid'))
    expect(await screen.findByText('QUITADO')).toBeInTheDocument()
    await waitFor(() => expect(debt()).toBe('nada'))
    await paper('A sua parte')
    expect(screen.queryByText('QUITADO')).toBeNull()
  })
})

describe('the run won', () => {
  it('tears my bill in two and closes the account', async () => {
    const again = vi.fn(), told = story('freed')
    const me = await play(told, { onAgain: again })
    expect(await screen.findByText('QUITADO')).toBeInTheDocument()
    expect(await screen.findByRole('status', { name: 'A sua conta' })).toHaveTextContent('Restanada')
    await cover('A conta fechou')
    expect(screen.queryByRole('status', { name: 'A sua conta' })).toBeNull()
    expect(list()).toMatchObject({ Ato: '3', Acordos: String(told[1]!.deals.length), Fichas: money(told[1]!.fichas) })
    await me.click(screen.getByRole('button', { name: 'Nova run' }))
    expect(again).toHaveBeenCalledOnce()
  })
})

describe('the run lost', () => {
  it('over the limit: the account first, then COBRADO and the ledger shut', async () => {
    const again = vi.fn(), told = story('collected')
    const me = await play(told, { onAgain: again })
    const slip = await paper('Você perdeu')
    await waitFor(() => expect(within(slip).getByRole('button')).toBeEnabled())
    expect(screen.queryByText('COBRADO')).toBeNull()
    await me.click(button(slip, 'Voltar ao livro'))
    expect(await screen.findByText('COBRADO')).toBeInTheDocument()
    expect(debt()).toBe(money(told[1]!.debt))
    await cover('Cobrado')
    const floor = told[1]!.map.find(({ id }) => id === told[1]!.path.at(-1))!.floor
    expect(screen.getByText(`A dívida passou do limite no andar ${floor}.`)).toBeInTheDocument()
    expect(list()['Dívida final']).toBe(money(told[1]!.debt))
    await me.click(screen.getByRole('button', { name: 'Dever de novo' }))
    expect(again).toHaveBeenCalledOnce()
  })

  it('to a boss: COBRADO at once', async () => {
    const told = story('boss_lost')
    await play(told)
    expect(await screen.findByText('COBRADO')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    await cover('Cobrado')
    expect(screen.getByText(/ficou com a sua conta\.$/)).toBeInTheDocument()
  })

  it('is already shut when I come back to it', async () => {
    await play([story('boss_lost')[1]!])
    await cover('Cobrado')
    expect(screen.queryByText('COBRADO')).toBeNull()
  })
})

describe('with full motion', () => {
  it('a tap takes me to the end of any of them', async () => {
    setUserReducedMotion(false)
    await play(story('boss_lost'))
    const mark = await screen.findByText('COBRADO')
    fireEvent.pointerDown(mark)
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Cobrado' })).toBeInTheDocument(), { timeout: 400 })
  })
})

it('a run given up is collected, and blames no limit', async () => {
  const before = story('lose')[0]!
  await play([{ ...before, phase: 'over', paper: {}, won: false, settled: {}, legal: [], open: [] } as typeof before])
  await cover('Cobrado')
  expect(screen.getByText('O credor ficou com a sua conta.')).toBeInTheDocument()
})

describe('the seed, once the run is over', () => {
  const seed = '0123456789abcdef0123456789abcdef'
  it.each([[true, 'Run conferida no seu navegador'], [false, 'A seed NÃO confere com o compromisso']])('checked: %s', async (ok, said) => {
    const [, over] = story('boss_lost')
    await play([over!], { proof: { seed, ok } })
    await cover('Cobrado')
    expect(screen.getByText(said)).toBeInTheDocument()
    expect(screen.getByText(seed)).toBeInTheDocument()
  })

  it('says nothing of the check while it is made', async () => {
    const [, over] = story('boss_lost')
    await play([over!], { proof: { seed, ok: null } })
    await cover('Cobrado')
    expect(screen.queryByText(/confe/)).toBeNull()
  })
})
