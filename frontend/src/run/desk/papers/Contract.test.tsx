import { render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ContractPaper } from '../../../net/protocol'
import { story, views } from '../../dev/stories'
import { Desk } from '../Desk'
import { acted, button, deal, lower, money, nameOf, onPaper, paper, play, priceOf, still } from './testkit'

vi.mock('../../art', async (original) => (await import('./pictures')).withoutPictures(original))
still()

const starts = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)

describe('negotiating a deal', () => {
  it('goes from what I win to what it asks, to my name on it, and the seal lands on the desk', async () => {
    const told = story('signed')
    const [offered, chosen, priced] = told.map((view) => view.paper as ContractPaper)
    const me = await play(told)
    const contract = await paper('O acordo do boss')
    expect(contract).toHaveTextContent('Você ganha')
    for (const benefit of offered!.offers!) expect(button(contract, starts(nameOf(benefit)))).toBeEnabled()
    expect(contract).not.toHaveTextContent('Em troca')

    await me.click(button(contract, starts(nameOf(chosen!.benefit!))))
    expect(acted).toHaveBeenLastCalledWith({ kind: 'benefit', index: offered!.offers!.indexOf(chosen!.benefit!) })
    await within(contract).findByText('Em troca')
    for (const benefit of offered!.offers!.filter((id) => id !== chosen!.benefit)) {
      await waitFor(() => expect(within(contract).queryByText(nameOf(benefit))).toBeNull())
    }
    expect(within(contract).queryByRole('button', { name: 'Assinar' })).toBeNull()

    await me.click(button(contract, starts(priceOf(priced!.price!))))
    expect(acted).toHaveBeenLastCalledWith({ kind: 'price', index: chosen!.prices!.indexOf(priced!.price!) })
    await me.click(await within(contract).findByRole('button', { name: 'Assinar' }))
    expect(acted).toHaveBeenLastCalledWith({ kind: 'sign' })

    expect(await screen.findByRole('button', { name: `Acordo: ${nameOf(chosen!.benefit!)}` })).toBeVisible()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('may be refused until it is signed, and only by its own button', async () => {
    const me = await play([onPaper('deal'), views.map!])
    const contract = await paper(/./)
    await me.keyboard('{Escape}')
    expect(acted).not.toHaveBeenCalled()
    await me.click(button(contract, 'Recusar'))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'decline' }))
  })

  it('says when a deal asks for nothing, and may be signed at once', async () => {
    const me = await play([onPaper('deal', { offers: ['tip'], benefit: 'tip', prices: [], free: true }, { legal: [{ kind: 'sign' }, { kind: 'decline' }] })])
    const contract = await paper(/./)
    expect(contract).toHaveTextContent('Nada. Este acordo não pede nada.')
    await me.click(button(contract, 'Assinar'))
    expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'sign' })
  })

  it('says what signing adds to the debt, and which of mine goes for it', async () => {
    await play([onPaper('deal', { offers: ['tip'], benefit: 'tip', prices: [], debt: 12_000, gives: 7 }, { deals: [deal(7, 'coupon')], legal: [{ kind: 'sign' }, { kind: 'decline' }] })])
    const contract = await paper(/./)
    expect(contract).toHaveTextContent('Assinar soma 12.000 à dívida.')
    expect(contract).toHaveTextContent(`Vai embora: ${nameOf('coupon')}.`)
  })

  it('says why it cannot be signed', async () => {
    const paperOf = { offers: ['tip'], benefit: 'tip', prices: ['limit_1500'], price: 'limit_1500' }
    await play([onPaper('deal', paperOf, { legal: [{ kind: 'decline' }] })])
    const contract = await paper(/./)
    expect(button(contract, 'Assinar')).toBeDisabled()
    expect(contract).toHaveTextContent('Passaria do limite da dívida.')
  })
})

describe('with every slot taken', () => {
  it('asks which one to break, and sends it with my name', async () => {
    const told = story('full')
    const mine = told[0]!.deals, signs = told[0]!.legal.filter((action) => action.kind === 'sign')
    const me = await play(told)
    const contract = await paper(/./)
    expect(contract).toHaveTextContent('Sem espaço: rompa um')
    expect(within(contract).queryByRole('button', { name: 'Assinar' })).toBeNull()
    expect(signs).toHaveLength(mine.length)
    const out = mine.find((one) => !told[1]!.deals.some(({ uid }) => uid === one.uid))!
    await me.click(button(contract, starts(nameOf(out.benefit))))
    expect(await within(contract).findByText(`Rompe: ${nameOf(out.benefit)}.`)).toBeInTheDocument()
    await me.click(button(contract, 'Assinar'))
    expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'sign', deal: out.uid })
    await waitFor(() => expect(screen.queryByRole('button', { name: `Acordo: ${nameOf(out.benefit)}` })).toBeNull())
  })

  it('lets it go when it was signed in another window', async () => {
    const [before, after] = story('full')
    const shown = render(<Desk view={before!} busy={false} onAct={acted} />)
    await paper(/./)
    shown.rerender(<Desk view={after!} busy={false} onAct={acted} />)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getAllByRole('button', { name: /^Acordo: / })).toHaveLength(after!.deals.length)
  })

  it('leaves out of it one that may not be broken, and says what breaking costs', async () => {
    const deals = [deal(1, 'coupon', { break_cost: 3000 }), deal(2, 'stretched_credit')]
    await play([onPaper('deal', { offers: ['tip'], benefit: 'tip', prices: [] }, { deals, slots: 2, used: 2, legal: [{ kind: 'sign', deal: 1 }, { kind: 'decline' }] })])
    const contract = await paper(/./)
    expect(button(contract, starts(nameOf('coupon')))).toHaveTextContent('Romper custa 3.000 Fichas.')
    expect(button(contract, starts(nameOf('stretched_credit')))).toBeDisabled()
    expect(contract).toHaveTextContent('Passaria do limite da dívida.')
  })
})

describe('a deal that comes in a style', () => {
  it('says its name and what it does, after the signature', async () => {
    const told = story('lucky')
    const me = await play(told)
    const contract = await paper(/./)
    await me.click(button(contract, 'Assinar'))
    expect(await within(contract).findByRole('heading', { name: 'Sem nada em troca' })).toBeInTheDocument()
    expect(contract).toHaveTextContent('O que ele pedia em troca ficou de fora.')
    expect(within(contract).queryByRole('button', { name: 'Assinar' })).toBeNull()
    await me.click(contract) // a tap: no need to wait
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('a deal bought at the shop', () => {
  const shelf = { offers: ['tip'], benefit: 'tip', prices: ['card_1_dearer', 'loss_1500'], cost: 8000, less: 3000 }
  const legal = [{ kind: 'price', index: 0 }, { kind: 'price', index: 1 }, { kind: 'sign' }, { kind: 'decline' }] as const

  it('says on each line how much I pay, and signs whole with nothing in return', async () => {
    const me = await play([onPaper('deal', shelf, { fichas: 9000, legal: [...legal] })])
    const contract = await paper('Comprar o acordo')
    expect(contract).toHaveTextContent('Quanto você paga')
    const whole = button(contract, /^8.000 Fichas Sem nada em troca\.$/)
    for (const price of shelf.prices) {
      expect(button(contract, starts(`3.000 Fichas Em troca: ${lower(priceOf(price))}`))).toBeEnabled()
    }
    await me.click(whole)
    expect(acted).not.toHaveBeenCalled()
    await me.click(await within(contract).findByRole('button', { name: 'Assinar' }))
    expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'sign' })
  })

  it('takes a price on for less', async () => {
    const me = await play([onPaper('deal', shelf, { fichas: 9000, legal: [...legal] })])
    await me.click(button(await paper('Comprar o acordo'), /^3.000 Fichas Em troca: perder/))
    expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'price', index: 1 })
  })

  it('turns off a line I cannot pay', async () => {
    await play([onPaper('deal', shelf, { fichas: 7900, legal: legal.filter(({ kind }) => kind !== 'sign') })])
    const contract = await paper('Comprar o acordo')
    expect(button(contract, /^8.000 Fichas/)).toBeDisabled()
    expect(button(contract, /^3.000 Fichas Em troca: o 1º/)).toBeEnabled()
  })

  it('goes back to the shop, which still sells it', async () => {
    const told = story('bought')
    const [shop, chosen] = told
    const sale = shop!.paper as { stock: { benefit: string; cost: number }[] }
    const me = await play([shop!, chosen!, shop!])
    await me.click(button(await paper('A loja'), `Comprar ${nameOf(sale.stock[0]!.benefit)}: ${money(sale.stock[0]!.cost)} Fichas`))
    await paper('Comprar o acordo')
    await me.keyboard('{Escape}')
    await waitFor(() => expect(acted).toHaveBeenLastCalledWith({ kind: 'decline' }))
    await paper('A loja')
  })
})
