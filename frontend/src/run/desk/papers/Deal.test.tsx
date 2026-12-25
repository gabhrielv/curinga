import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { RunView } from '../../../net/protocol'
import { views } from '../../dev/stories'
import { acted, button, deal, nameOf, paper, play, priceOf, still } from './testkit'

vi.mock('../../art', async (original) => (await import('./pictures')).withoutPictures(original))
still()

const deals = [deal(1, 'tip', { price: 'loss_1500', style: 'cash' }), deal(2, 'coupon'), deal(3, 'good_bed', { break_cost: 3000 }), deal(4, 'encore', { off: true, style: 'aside', bought: true })]
const mine = (desk: Partial<RunView> = {}) => ({ ...views.map!, deals, used: 3, legal: [...views.map!.legal, ...[1, 2, 3].map((uid) => ({ kind: 'break' as const, deal: uid }))], ...desk }) as RunView
const seal = (benefit: string) => screen.getByRole('button', { name: `Acordo: ${nameOf(benefit)}` })

describe('a deal of mine', () => {
  it('opens from its seal: what it gives, what it asks, how it came', async () => {
    const me = await play([mine()])
    await me.click(seal('tip'))
    const slip = await paper(nameOf('tip'))
    expect(slip).toHaveTextContent('Você ganha')
    expect(slip).toHaveTextContent(priceOf('loss_1500'))
    expect(slip).toHaveTextContent('Cada vitória abate mais 2.000.')
    await me.click(button(slip, 'Guardar'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(acted).not.toHaveBeenCalled()
  })

  it('says when it asks for nothing, when it is off, and what a style paid for costs', async () => {
    const me = await play([mine()])
    await me.click(seal('encore'))
    const slip = await paper(nameOf('encore'))
    expect(slip).toHaveTextContent('Desligado neste ato.')
    expect(slip).toHaveTextContent('Cada derrota soma mais 3.000.')
    await me.click(button(slip, 'Guardar'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await me.click(seal('coupon'))
    expect(await paper(nameOf('coupon'))).toHaveTextContent('Nada.')
  })

  it('may be broken, and the seal leaves the desk', async () => {
    const me = await play([mine(), mine({ deals: deals.slice(1), used: 2 })])
    await me.click(seal('tip'))
    const slip = await paper(nameOf('tip'))
    expect(slip).toHaveTextContent('Romper joga o acordo fora, sem devolver nada.')
    await me.click(button(slip, 'Romper'))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'break', deal: 1 }))
    await waitFor(() => expect(screen.queryByRole('button', { name: `Acordo: ${nameOf('tip')}` })).toBeNull())
  })

  it('says what breaking costs, and why it cannot be', async () => {
    const me = await play([mine({ fichas: 2000, legal: [...views.map!.legal, { kind: 'break', deal: 1 }] })])
    await me.click(seal('good_bed'))
    let slip = await paper(nameOf('good_bed'))
    expect(button(slip, 'Romper por 3.000')).toBeDisabled()
    expect(slip).toHaveTextContent('Faltam Fichas.')
    await me.click(button(slip, 'Guardar'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await me.click(seal('coupon'))
    slip = await paper(nameOf('coupon'))
    expect(button(slip, 'Romper')).toBeDisabled()
    expect(slip).toHaveTextContent('Passaria do limite da dívida.')
  })
})
