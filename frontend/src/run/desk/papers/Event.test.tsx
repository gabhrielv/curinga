import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ptBR from '../../../i18n/pt-BR.json'
import type { EventPaper, RunAction, RunView } from '../../../net/protocol'
import fixtures from '../../dev/fixtures.json'
import { story, views } from '../../dev/stories'
import { acted, button, deal, nameOf, onPaper, paper, play, still } from './testkit'

vi.mock('../../art', async (original) => (await import('./pictures')).withoutPictures(original))
still()

type Change = EventPaper['choices'][number]
const at = (event: string, changes: Record<string, Partial<Change>> = {}, desk: Partial<RunView> = {}, more: Partial<EventPaper> = {}) => {
  const choices = fixtures.catalog.events[event as keyof typeof fixtures.catalog.events].map((id) => ({ id, fichas: 0, debt: 0, ...changes[id] }))
  return onPaper('event', { event, choices, ...more }, { legal: choices.map((_, index): RunAction => ({ kind: 'choose', index })), ...desk })
}
const words = ptBR.run.events

describe('an event', () => {
  it.each(Object.keys(fixtures.catalog.events))('%s: its story and each way out of it', async (event) => {
    await play([at(event)])
    const { name, text, choices } = words[event as keyof typeof words]
    const slip = await paper(name)
    expect(slip).toHaveTextContent(text)
    expect(within(slip).getAllByRole('button')).toHaveLength(Object.keys(choices).length)
    expect(slip.textContent).not.toMatch(/\{\{|undefined|NaN/)
  })

  it('says the sums of a choice, and sends it', async () => {
    const me = await play([at('loan', { take: { fichas: 15_000, debt: 20_000 } }), views.map!])
    await me.click(button(await paper('O empréstimo'), 'Aceitar +15.000 Fichas e +20.000 de dívida.'))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'choose', index: 0 }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it.each([
    ['accountant', 'pay', { fichas: -6000, debt: -10_000 }, { fichas: 5000, debt: 9000 }, 'Faltam Fichas.'],
    ['accountant', 'pay', { fichas: -6000, debt: -10_000 }, { fichas: 9000, debt: 0 }, 'Você não deve nada.'],
    ['loan', 'take', { fichas: 15_000, debt: 20_000 }, { debt: 31_000, limit: 50_000 }, 'Passaria do limite da dívida.'],
    ['collector', 'trade', {}, { deals: [] }, 'Nenhum acordo seu serve.'],
    ['fountain', 'wash', { debt: 3000 }, { debt: 0, deals: [deal(1, 'tip')] }, 'Nenhum acordo seu serve.'],
  ])('turns off a choice of %s I cannot take, and says why', async (event, id, change, desk, why) => {
    const view = at(event, { [id]: change }, desk)
    const index = (view.paper as EventPaper).choices.findIndex((choice) => choice.id === id)
    await play([{ ...view, legal: view.legal.filter((action) => action.index !== index) }])
    const off = within(await paper(/./)).getAllByRole('button')[index]!
    expect(off).toBeDisabled()
    expect(off).toHaveTextContent(why)
  })

  it('shows the seller\'s deal, and what it costs', async () => {
    const view = at('peddler', {}, { fichas: 3000 }, { benefit: 'tip', cost: 4000 })
    await play([{ ...view, legal: view.legal.slice(1) }])
    const slip = await paper('O vendedor ambulante')
    expect(slip).toHaveTextContent(nameOf('tip'))
    expect(slip).toHaveTextContent('4.000 Fichas')
    expect(button(slip, /^Comprar/)).toHaveTextContent('Faltam Fichas.')
  })

  it('shows the boss the fortune teller turned', async () => {
    await play([at('wandering_teller', {}, {}, { boss: { id: 'landlady', game: 'blackjack', numbers: { stands: 18 } } })])
    expect(await paper('A cartomante errante')).toHaveTextContent('A carta mostra A Dona da Casa: O dealer para no 18 em vez do 17.')
  })

  it('asks which deal a choice is about', async () => {
    const deals = [deal(1, 'tip'), deal(2, 'encore')]
    const legal: RunAction[] = [{ kind: 'choose', index: 0, deal: 1 }, { kind: 'choose', index: 1 }]
    const me = await play([at('collector', {}, { deals, legal })])
    await me.click(button(await paper('O colecionador'), /^Trocar um acordo/))
    const which = await paper('Trocar qual acordo?')
    expect(within(which).queryByText(nameOf('encore'))).toBeNull()
    await me.click(button(which, new RegExp(nameOf('tip'))))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'choose', index: 0, deal: 1 }))
  })

  it('and two of them at the mirror', async () => {
    const deals = [deal(1, 'tip', { style: 'cash' }), deal(2, 'coupon'), deal(3, 'good_bed'), deal(4, 'encore', { style: 'clean' })]
    const legal: RunAction[] = [{ kind: 'choose', index: 0, deal: 1, other: 2 }, { kind: 'choose', index: 0, deal: 1, other: 3 }, { kind: 'choose', index: 0, deal: 4, other: 2 }, { kind: 'choose', index: 1 }]
    const me = await play([at('mirror', {}, { deals, legal })])
    await me.click(button(await paper('O espelho'), /^Encostar os dois/))
    const from = await paper('Tirar o estilo de qual?')
    expect(button(from, new RegExp(nameOf('tip')))).toHaveTextContent('À vista')
    expect(within(from).getAllByRole('button')).toHaveLength(3) // two deals and the way back
    await me.click(button(from, new RegExp(nameOf('encore'))))
    const to = await paper('E dar a qual?')
    expect(within(to).queryByText(nameOf('good_bed'))).toBeNull()
    await me.click(button(to, new RegExp(nameOf('coupon'))))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'choose', index: 0, deal: 4, other: 2 }))
  })
})

describe('what chance decided', () => {
  it.each([[5000, 'Dois seis. O homem conta 10.000 Fichas e guarda o copo.'], [-5000, 'Um e dois. O homem recolhe as suas Fichas sem levantar os olhos.']])('the dice, %i', async (change, said) => {
    const table = at('dice', { bet: { fichas: -5000 } }, { fichas: 9000 })
    const me = await play([table, { ...views.map!, fichas: 9000 + change }])
    await me.click(button(await paper('A mesa de dados'), /^Apostar 5\.000 Fichas/))
    await waitFor(async () => expect(await paper('A mesa de dados')).toHaveTextContent(said))
    await me.click(button(await paper('A mesa de dados'), 'Seguir'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByLabelText(`${new Intl.NumberFormat('pt-BR').format(9000 + change)} Fichas`)).toBeInTheDocument()
  })

  it('the deal the inspector took', async () => {
    const told = story('inspector')
    const lost = told[0]!.deals.find(({ uid }) => !told[1]!.deals.some((kept) => kept.uid === uid))!
    const me = await play(told)
    await me.click(button(await paper('O fiscal'), /^Entregar um/))
    await waitFor(async () => expect(await paper('O fiscal')).toHaveTextContent(`Ele escolhe ${nameOf(lost.benefit)}`))
  })
})
