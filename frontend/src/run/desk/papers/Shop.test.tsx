import { waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { RunAction } from '../../../net/protocol'
import { acted, button, deal, money, nameOf, onPaper, paper, play, priceOf, still } from './testkit'

vi.mock('../../art', async (original) => (await import('./pictures')).withoutPictures(original))
still()

const stock = [
  { benefit: 'tip', cost: 8000, less: 3000, sold: false },
  { benefit: 'magnifier', cost: 8000, less: null, sold: true },
  { benefit: 'encore', cost: 18_000, less: 13_000, sold: false },
]
const deals = [deal(1, 'coupon', { price: 'loss_1500' }), deal(2, 'good_bed')]
const legal: RunAction[] = [{ kind: 'buy', index: 0 }, { kind: 'strip', deal: 1 }, { kind: 'leave' }]
const shop = (more = {}, desk = {}) => onPaper('shop', { stock, strip_cost: 5000, stripped: false, ...more }, { fichas: 9500, debt: 4000, deals, legal, pay_max: 4000, ...desk })

describe('the shop', () => {
  it('shows both prices of each deal, what is sold, and what I cannot pay', async () => {
    const me = await play([shop()])
    const sheet = await paper('A loja')
    expect(sheet).toHaveTextContent('Você tem 9.500 Fichas.')
    const [first, sold, dear] = within(sheet).getAllByRole('listitem')
    expect(first).toHaveTextContent('8.000')
    expect(first).toHaveTextContent('ou 3.000')
    expect(within(sold!).queryByRole('button', { name: /Comprar/ })).toBeNull()
    expect(sold).toHaveTextContent('Vendido')
    expect(button(dear!, `Comprar ${nameOf('encore')}: 18.000 Fichas`)).toBeDisabled()
    await me.click(button(first!, `Comprar ${nameOf('tip')}: 8.000 Fichas`))
    expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'buy', index: 0 })
  })

  it('cleans one of the deals that ask for something', async () => {
    const me = await play([shop(), shop({ stripped: true }, { deals: [deal(1, 'coupon'), deals[1]!], legal: [{ kind: 'leave' }] })])
    await me.click(button(await paper('A loja'), 'Limpar um acordo: 5.000 Fichas'))
    const which = await paper('Limpar qual acordo?')
    expect(within(which).queryByText(nameOf('good_bed'))).toBeNull()
    expect(which).toHaveTextContent(priceOf('loss_1500'))
    await me.click(button(which, new RegExp(nameOf('coupon'))))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'strip', deal: 1 }))
    await waitFor(async () => expect(await paper('A loja')).toHaveTextContent('Feito'))
  })

  it('says when none of mine asks for anything', async () => {
    await play([shop({}, { deals: [deals[1]!], legal: [{ kind: 'leave' }] })])
    const sheet = await paper('A loja')
    expect(sheet).toHaveTextContent('Nenhum acordo seu pede algo em troca.')
    expect(button(sheet, 'Limpar um acordo: 5.000 Fichas')).toBeDisabled()
  })

  it('is left by its own button, and not by a slip of the hand', async () => {
    const me = await play([shop()])
    const sheet = await paper('A loja')
    await me.keyboard('{Escape}')
    expect(acted).not.toHaveBeenCalled()
    await me.click(button(sheet, 'Sair da loja'))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'leave' }))
  })
})

describe('paying the debt off', () => {
  const amount = (on: HTMLElement) => within(on).getByRole('status').textContent

  it('moves by 1.000, from the most I can down to nothing', async () => {
    const me = await play([shop({}, { debt: 12_000, fichas: 3400, pay_max: 3000 })])
    const sheet = await paper('A loja')
    expect(amount(sheet)).toBe('3.000')
    expect(button(sheet, 'Mais 1.000')).toBeDisabled()
    await me.click(button(sheet, 'Menos 1.000'))
    expect(amount(sheet)).toBe('2.000')
    await me.click(button(sheet, 'Pagar 2.000'))
    expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'pay', amount: 2000 })
    await me.click(button(sheet, 'Menos 1.000'))
    await me.click(button(sheet, 'Menos 1.000'))
    expect(amount(sheet)).toBe('0')
    expect(button(sheet, 'Menos 1.000')).toBeDisabled()
    expect(button(sheet, 'Pagar 0')).toBeDisabled()
  })

  it('never says more than I owe', async () => {
    const me = await play([shop({}, { debt: 2300, fichas: 9500, pay_max: 3000 })])
    const sheet = await paper('A loja')
    expect(amount(sheet)).toBe(money(2300))
    await me.click(button(sheet, 'Pagar 2.300'))
    expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'pay', amount: 3000 })
  })

  it('starts again from the most I can when the debt has moved', async () => {
    const me = await play([shop({}, { debt: 5000, fichas: 9000, pay_max: 5000 }), shop({}, { debt: 3000, fichas: 2000, pay_max: 2000 })])
    const sheet = await paper('A loja')
    await me.click(button(sheet, 'Pagar 5.000'))
    await waitFor(() => expect(amount(sheet)).toBe('2.000'))
  })

  it('says why it cannot be', async () => {
    await play([shop({}, { debt: 0, pay_max: 0 })])
    const sheet = await paper('A loja')
    expect(sheet).toHaveTextContent('Você não deve nada.')
    expect(within(sheet).queryByRole('button', { name: /^Pagar/ })).toBeNull()
  })
})
