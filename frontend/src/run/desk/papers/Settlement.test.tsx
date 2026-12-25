import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../../../design/motion'
import type { RunView, Settled, SettledLine } from '../../../net/protocol'
import { story, views, type Story } from '../../dev/stories'
import { acted, button, deal, debt, money, nameOf, paper, play, still } from './testkit'

vi.mock('../../art', async (original) => (await import('./pictures')).withoutPictures(original))
still()

const owed = (amount: number) => (amount ? money(amount) : 'nada')
const TITLES = { win: 'Você venceu', draw: 'Empate', lose: 'Você perdeu' }
const end = async (slip: HTMLElement) => waitFor(() => expect(within(slip).getByRole('button')).toBeEnabled())
const sum = (slip: HTMLElement) => within(slip).getByTestId('sum').textContent

/** A fight of the fixtures that ends with this account. */
function ended(settled: Partial<Settled> & { lines: SettledLine[] }, desk: Partial<RunView> = {}): RunView[] {
  const last = settled.lines.reduce((now, line) => now + line.amount, settled.debt ?? 0)
  return [views.fight!, { ...views.map!, debt: last, ...desk, settled: { stop: '1-0', result: 'win', asked: 0, steps: 10, debt: 0, after: last, fichas: 0, ...settled } } as RunView]
}
const line = (kind: SettledLine['kind'], amount = 0, more: Partial<SettledLine> = {}): SettledLine => ({ kind, amount, fichas: 0, ...more })

describe('the account of a fight', () => {
  it.each<Story>(['win', 'elite', 'lose', 'saved'])('%s: tells the server\'s lines and ends on its debt', async (name) => {
    const [, after] = story(name)
    const told = after!.settled as Settled
    await play(story(name))
    const slip = await paper(TITLES[told.result])
    await end(slip)
    expect(sum(slip)).toBe(owed(after!.debt))
    expect(slip).toHaveTextContent('2 cartas pedidas')
    expect(slip).toHaveTextContent(`${told.steps} passos na mesa`)
    expect(within(slip).getByRole('img', { name: `Régua: ${told.result === 'win' ? 10 : told.steps} de 10` })).toBeInTheDocument()
    const moved = told.lines.filter((one) => one.kind !== 'step' && (one.amount || (one.fichas && one.kind !== 'house')))
    expect(within(slip).queryAllByRole('listitem')).toHaveLength(moved.length)
    if (told.fichas) expect(slip).toHaveTextContent(`+${money(told.fichas)}`)
  })

  it('names whose each line is', async () => {
    const before = views.fight!
    const lines = [
      line('step', -1000, { step: 10 }), line('defeat', 15_000), line('deal', 1500, { deal: 1 }), line('ascension', 3000, { change: 'a4' }),
      line('ascension', 500, { change: 'limit' }), line('promise', 15_000, { promise: 'blind_bet' }), line('saved', -9000, { benefit: 'encore' }),
      line('deal', 0, { deal: 1, fichas: 2000 }), line('deal', 0, { deal: 1 }),
    ]
    const [, after] = ended({ result: 'lose', debt: 20_000, steps: 9, fichas: 2000, lines })
    await play([{ ...before, deals: [deal(1, 'tip')] }, after!])
    const slip = await paper('Você perdeu')
    await end(slip)
    expect(within(slip).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Derrota+15.000', `${nameOf('tip')}+1.500`, 'Ascensão 4+3.000', 'Infinito+500', 'O combinado+15.000',
      'O fiador pagou por você−9.000', `${nameOf('tip')}+2.000 Fichas`,
    ])
    expect(slip).toHaveTextContent(`${nameOf('encore')} se perdeu.`)
  })

  it('goes back to the ledger, where the new debt is written', async () => {
    const told = story('lose')
    const me = await play(told)
    expect(debt()).toBe(owed(told[0]!.debt))
    const slip = await paper('Você perdeu')
    await end(slip)
    await me.click(button(slip, 'Voltar ao livro'))
    await waitFor(() => expect(debt()).toBe(owed(told[1]!.debt)))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(acted).not.toHaveBeenCalled()
  })

  it('an elite beaten goes on to its deal', async () => {
    const me = await play(story('elite'))
    const slip = await paper('Você venceu')
    await end(slip)
    await me.click(button(slip, 'Voltar ao livro'))
    await paper('A elite paga em acordo')
  })

  it('a draw with a boss, or a guarantor, means the same boss again', async () => {
    const again = { phase: 'fight', paper: {} } as Partial<RunView>
    await play(ended({ result: 'draw', stop: 'boss', debt: 7000, steps: 4, lines: [] }, again))
    const slip = await paper('Empate')
    await end(slip)
    expect(slip).toHaveTextContent('O boss não sai da mesa.')
    expect(button(slip, 'Jogar de novo')).toBeEnabled()
    expect(sum(slip)).toBe('7.000')
  })

  it('is not told twice', async () => {
    const [, after] = story('win')
    await play([after!])
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('with full motion', () => {
  it('a tap finishes the account at once, on the same debt', async () => {
    setUserReducedMotion(false)
    const told = ended({ result: 'win', debt: 9000, steps: 0, fichas: 5000, lines: [...Array.from({ length: 10 }, (_, i) => line('step', -900, { step: i + 1 })), line('house', 0, { fichas: 5000 })] })
    await play(told)
    const slip = await paper('Você venceu')
    expect(button(slip, 'Voltar ao livro')).toBeDisabled()
    fireEvent.pointerDown(slip)
    await waitFor(() => expect(button(slip, 'Voltar ao livro')).toBeEnabled(), { timeout: 300 })
    expect(sum(slip)).toBe('nada')
    expect(slip).toHaveTextContent('+5.000')
  })
})
