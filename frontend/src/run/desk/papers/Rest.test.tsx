import { waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { RunAction } from '../../../net/protocol'
import { acted, button, deal, nameOf, onPaper, paper, play, still } from './testkit'

vi.mock('../../art', async (original) => (await import('./pictures')).withoutPictures(original))
still()

const styles = [{ style: 'cash', cost: 8000 }, { style: 'guarantor', cost: 10_000 }, { style: 'aside', cost: 10_000 }]
const deals = [deal(1, 'coupon', { style: 'cash' }), deal(2, 'good_bed'), deal(3, 'tip')]
const legal: RunAction[] = [{ kind: 'soothe' }, { kind: 'style', deal: 2, style: 'cash' }, { kind: 'style', deal: 3, style: 'cash' }, { kind: 'leave' }]
const rest = (more = {}, desk = {}) => onPaper('rest', { used: false, soothe: 10_000, styles, ...more }, { fichas: 9000, debt: 14_000, pay_max: 9000, deals, legal, ...desk })

describe('the rest', () => {
  it('sleeps the debt lower, once', async () => {
    const me = await play([rest(), rest({ used: true }, { debt: 4000, legal: [{ kind: 'leave' }] })])
    const sheet = await paper('Descanso')
    await me.click(button(sheet, /^Dormir Abate 10\.000 da dívida\.$/))
    expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'soothe' })
    await waitFor(() => expect(sheet).toHaveTextContent('Descansado.'))
    expect(within(sheet).queryByRole('button', { name: /^Dormir/ })).toBeNull()
    expect(within(sheet).getByRole('button', { name: /^Pagar/ })).toBeEnabled() // paying is not resting
    await me.click(button(sheet, 'Seguir'))
    await waitFor(() => expect(acted).toHaveBeenLastCalledWith({ kind: 'leave' }))
  })

  it('has nothing to sleep off when nothing is owed', async () => {
    await play([rest({}, { debt: 0, pay_max: 0, legal: legal.slice(1) })])
    const sleep = button(await paper('Descanso'), /^Dormir/)
    expect(sleep).toBeDisabled()
    expect(sleep).toHaveTextContent('Você não deve nada.')
  })

  it('gives a style: which deal first, then which style', async () => {
    const me = await play([rest(), rest({ used: true }, { legal: [{ kind: 'leave' }] })])
    await me.click(button(await paper('Descanso'), /^Dar um estilo À vista, Com fiador e Por fora/))
    const which = await paper('Estilo em qual acordo?')
    expect(within(which).queryByText(nameOf('coupon'))).toBeNull() // it has one already
    await me.click(button(which, new RegExp(nameOf('tip'))))
    const sheet = await paper(nameOf('tip'))
    expect(sheet).toHaveTextContent('Cada vitória abate mais 2.000.')
    expect(button(sheet, 'Com fiador: 10.000 Fichas')).toBeDisabled()
    expect(sheet).toHaveTextContent('Não ocupa espaço. Cada derrota soma mais 3.000.')
    await me.click(button(sheet, 'À vista: 8.000 Fichas'))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'style', deal: 3, style: 'cash' }))
    await waitFor(async () => expect(await paper('Descanso')).toHaveTextContent('Descansado.'))
  })

  it('steps back from a style to the deals, and to the rest', async () => {
    const me = await play([rest()])
    await me.click(button(await paper('Descanso'), /^Dar um estilo/))
    await me.click(button(await paper('Estilo em qual acordo?'), new RegExp(nameOf('tip'))))
    await paper(nameOf('tip'))
    await me.keyboard('{Escape}')
    await paper('Estilo em qual acordo?')
    await me.keyboard('{Escape}')
    await paper('Descanso')
    expect(acted).not.toHaveBeenCalled()
  })

  it.each([
    ['none is for sale', { styles: [] }, {}, 'Nesta run não há estilos à venda.'],
    ['every deal has one', {}, { deals: [deals[0]!] }, 'Nenhum acordo seu pode receber um.'],
    ['the cheapest is too dear', {}, { fichas: 7000 }, 'Faltam Fichas.'],
  ])('says why when %s', async (_, more, desk, why) => {
    await play([rest(more, { legal: [{ kind: 'soothe' }, { kind: 'leave' }], ...desk })])
    const style = button(await paper('Descanso'), /^Dar um estilo/)
    expect(style).toBeDisabled()
    expect(style).toHaveTextContent(why)
  })
})
