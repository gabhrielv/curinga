import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { gsap } from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../../design/motion'
import type { HouseView, RunView } from '../../net/protocol'
import { story } from '../dev/stories'
import { type HouseOpts, useHouse } from './useHouse'
import { DUELS } from './testkit'

// The pause, the strip and the offer as a table holds them, on the accounts the server really sent.
const acted = vi.fn()
const left = vi.fn()
const run = story('elite')[0]!
const bossRun = story('boss_lost')[0]!
const NAMES: Record<string, string> = { 'blackjack.gala_round': 'Rodada de gala', 'blackjack.white_flag': 'Bandeira branca', 'blackjack.white_flag+': 'Bandeira branca+' }
const cards = { name: (id: string) => NAMES[id] ?? id, rule: (id: string) => `Regra de ${id}`, brief: (id: string) => `Em resumo, ${id}`, picture: (id: string) => <i data-card={id} />, back: () => <i data-back /> }

type Host = Partial<HouseOpts> & { told: HouseView | undefined; view?: RunView }
function Table({ told, newest = told, view = run, ...opts }: Host) {
  const house = useHouse({ game: 'blackjack', told, newest, run: { view, onLeave: left }, cards, hand: [], onAction: acted, ...opts })
  return <><div inert={house.pausedAt !== null}>{house.seal}</div><output data-testid="still">{String(house.pausedAt !== null)}</output>{house.over}</>
}
const show = (host: Host) => {
  const client = new QueryClient()
  const at = (now: Host) => <QueryClientProvider client={client}><Table {...now} /></QueryClientProvider>
  const r = render(at(host))
  return { ...r, rerender: (next: Host) => r.rerender(at({ ...host, ...next })) }
}

const [waiting, , mine, asked, taken] = DUELS.duel
const before = DUELS.duel[5]!, stepped = DUELS.duel[6]!
const seal = () => screen.queryByRole('button', { name: 'Pausar e ver a conta' })
const slip = () => screen.findByRole('dialog', { name: 'Você deve à Casa' })
const strip = () => document.querySelector<HTMLElement>('.house-strip')
const open = async () => { fireEvent.click(seal()!); return slip() }
const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

// the strip's reading time runs even with reduced motion: twenty times as fast here
beforeEach(() => { setUserReducedMotion(true); gsap.globalTimeline.timeScale(20); acted.mockClear(); left.mockClear() })
afterEach(() => { setUserReducedMotion(null); gsap.globalTimeline.timeScale(1) })

describe('the seal', () => {
  it('is all that lies on the table, and a table that is not of a run has none', async () => {
    const { container, unmount } = show({ told: mine })
    expect(seal()).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(strip()).toBeNull())
    expect(container.querySelector('.desk')).toBeNull()
    unmount()
    show({ told: undefined })
    expect(seal()).toBeNull()
  })

  it('stops the table and says the debt first, beside its limit, with the ruler and the next step', async () => {
    show({ told: { ...mine!, steps: 3 } })
    const paper = await open()
    expect(screen.getByTestId('still')).toHaveTextContent('true')
    expect(within(paper).getByTestId('sum')).toHaveTextContent(/^12\.000$/)
    expect(paper).toHaveTextContent('de 50.000')
    expect(within(paper).getByRole('img', { name: 'Régua: 3 de 10' }).querySelectorAll('svg')).toHaveLength(3)
    expect(paper).toHaveTextContent('O próximo passo abate 1.000.')
    fireEvent.click(within(paper).getByRole('button', { name: 'Continuar' }))
    await gone()
    expect(screen.getByTestId('still')).toHaveTextContent('false')
    expect(acted).not.toHaveBeenCalled()
  })

  it.each([
    [{ steps: 10, next_step: 0 }, 'Os 10 passos já foram dados.'],
    [{ debt: 0, next_step: 0 }, 'Você não deve nada: um passo não abate.'],
  ])('says what the next step does with %o', async (now, said) => {
    show({ told: { ...mine!, ...now } })
    expect(await open()).toHaveTextContent(said)
  })

  it('opens and closes with Escape, one paper at a time, and gives the seal the keyboard back', async () => {
    show({ told: mine })
    seal()!.focus()
    fireEvent.keyDown(window, { key: 'Escape' })
    const paper = await slip()
    fireEvent.click(within(paper).getByRole('button', { name: /^Opções/ }))
    await screen.findByRole('dialog', { name: 'Opções' })
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Opções' })).toBeNull())
    expect(await slip()).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    await gone()
    await waitFor(() => expect(seal()).toHaveFocus())
  })

  it('leaves Escape to a card I am reading', () => {
    show({ told: mine, reading: true })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('goes once the fight is over', () => {
    show({ told: mine, ended: true })
    expect(seal()).toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('asking for one more card', () => {
  it('says the price, asks once, writes the new debt and gives the table back with the offer', async () => {
    const { rerender } = show({ told: mine })
    const paper = await open()
    const ask = within(paper).getByRole('button', { name: 'Pedir carta 1.000' })
    fireEvent.click(ask)
    fireEvent.click(ask)
    expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'ask_card', pay: 'debt' })
    expect(ask).toBeDisabled()
    // the table stands still, so it has not told the new view yet
    rerender({ told: mine, newest: asked })
    await waitFor(() => expect(within(paper).getByTestId('sum')).toHaveTextContent(/^13\.000$/))
    await gone()
    expect(screen.getByTestId('still')).toHaveTextContent('false')
    rerender({ told: asked })
    expect(await screen.findByRole('region', { name: 'A casa oferece' })).toBeInTheDocument()
    // dealt face down: each has its back
    expect(document.querySelectorAll('.house-card [data-card]')).toHaveLength(2)
    expect(document.querySelectorAll('.house-card [data-back]')).toHaveLength(2)
  })

  it('a table that goes while the pen writes takes the pen with it', async () => {
    const lost = vi.fn()
    const { process } = globalThis as unknown as { process: Record<'on' | 'off', (event: string, heard: () => void) => void> }
    process.on('unhandledRejection', lost)
    const { rerender, unmount } = show({ told: mine })
    fireEvent.click(within(await open()).getByRole('button', { name: 'Pedir carta 1.000' }))
    rerender({ told: mine, newest: asked })
    unmount()
    await new Promise((resolve) => setTimeout(resolve, 60))
    process.off('unhandledRejection', lost)
    expect(lost).not.toHaveBeenCalled()
  })

  it('keeps saying what I asked for while the pen writes, whatever the new view says of the next one', async () => {
    setUserReducedMotion(false)
    const { rerender } = show({ told: mine })
    const paper = await open()
    fireEvent.click(within(paper).getByRole('button', { name: 'Pedir carta 1.000' }))
    rerender({ told: asked })
    expect(within(paper).getByRole('button', { name: 'Pedir carta 1.000' })).toBeDisabled()
    expect(within(paper).queryByText('Peça na sua vez')).toBeNull()
    await gone()
  })

  it('may be asked again after a refusal', async () => {
    const { rerender } = show({ told: mine })
    const paper = await open()
    fireEvent.click(within(paper).getByRole('button', { name: /^Pedir carta/ }))
    rerender({ told: mine, refused: { code: 'ILLEGAL_ACTION', message: 'no' } })
    fireEvent.click(within(paper).getByRole('button', { name: /^Pedir carta/ }))
    expect(acted).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['turn', 'Peça na sua vez'], ['full', 'Mão cheia: jogue uma'], ['limit', 'Passaria do limite'], ['none', 'Nenhuma serve agora'],
  ] as const)('says why not: %s', async (why_not, said) => {
    show({ told: { ...mine!, why_not } })
    const button = within(await open()).getByRole('button', { name: said })
    expect(button).toBeDisabled()
  })

  it('waits for the table to tell what it is behind on', async () => {
    show({ told: mine, newest: before })
    expect(within(await open()).getByRole('button', { name: 'Peça na sua vez' })).toBeDisabled()
  })

  it('says that a hand must be seen first, before the cards', async () => {
    show({ told: waiting, early: true })
    expect(within(await open()).getByRole('button', { name: 'Peça depois de ver as suas cartas' })).toBeDisabled()
  })

  it('is free when the house says so', async () => {
    show({ told: { ...mine!, price: 0 } })
    expect(within(await open()).getByRole('button', { name: 'Pedir carta grátis' })).toBeEnabled()
  })

  it('takes Fichas when a deal lets them pay, and only them when the debt cannot grow', async () => {
    const { unmount } = show({ told: { ...mine!, pay: ['debt', 'fichas'], purse: 8000 } })
    let paper = await open()
    fireEvent.click(within(paper).getByRole('button', { name: 'Pagar com 1.000 das suas 8.000 Fichas' }))
    expect(acted).toHaveBeenLastCalledWith({ kind: 'ask_card', pay: 'fichas' })
    unmount()
    show({ told: DUELS.duel_fichas[2] })
    paper = await open()
    fireEvent.click(within(paper).getByRole('button', { name: 'Pedir carta 1.000 Fichas' }))
    expect(acted).toHaveBeenLastCalledWith({ kind: 'ask_card', pay: 'fichas' })
  })
})

describe('the sheets', () => {
  const sheet = async (name: RegExp, title: string, host: Partial<Host> = {}) => {
    show({ told: mine, ...host })
    fireEvent.click(within(await open()).getByRole('button', { name }))
    return screen.findByRole('dialog', { name: title })
  }

  it('Meus acordos: each deal written out, with how many fit', async () => {
    const paper = await sheet(new RegExp(`^Meus acordos ${run.used} de ${run.slots}$`), 'Meus acordos')
    expect(within(paper).getAllByRole('listitem')).toHaveLength(run.deals.length)
    fireEvent.click(within(paper).getByRole('button', { name: 'Voltar' }))
    expect(await slip()).toBeVisible()
  })

  it('Cartas da casa: all of this game by rarity, how often each comes, and what I hold', async () => {
    const paper = await sheet(/^Cartas da casa 10$/, 'Cartas da casa', { told: taken, hand: ['blackjack.white_flag'] })
    expect(paper).toHaveTextContent('a casa mostra 2, e você fica com 1')
    const [common, rare, legendary] = taken!.cards
    expect(within(paper).getByRole('heading', { name: `Comuns ${common!.percent}% das vezes` })).toBeInTheDocument()
    expect(within(paper).getByRole('heading', { name: `Raras ${rare!.percent}% das vezes` })).toBeInTheDocument()
    expect(within(paper).getByRole('heading', { name: `Lendárias ${legendary!.percent}% das vezes` })).toBeInTheDocument()
    expect(within(paper).getAllByRole('listitem')).toHaveLength(10)
    expect(within(paper).getByText('Bandeira branca').closest('li')).toHaveTextContent('Na sua mão')
    expect(within(paper).getAllByText('Na sua mão')).toHaveLength(1)
  })

  it('an improved card in my hand counts as the card, and says what it does better', async () => {
    const paper = await sheet(/^Cartas da casa/, 'Cartas da casa', { hand: ['blackjack.white_flag+'] })
    const held = within(paper).getByText('Na sua mão').closest('li')!
    expect(held.querySelector('[data-card="blackjack.white_flag+"]')).toBeInTheDocument()
    expect(held).toHaveTextContent('Bandeira branca+Regra de blackjack.white_flag+Melhorada: também depois de pedir.')
    expect(paper.querySelectorAll('[data-card$="+"]')).toHaveLength(1)
    expect(within(paper).getAllByText(/^Melhorada: /)).toHaveLength(1)
  })

  it('Esta luta: how it is won, each rival, a step, a win and a loss', async () => {
    const paper = await sheet(/^Esta luta/, 'Elite de 21')
    expect(paper).toHaveTextContent('Termine as 10 rodadas com mais fichas que os rivais.')
    expect(paper).toHaveTextContent('O Atento: Na última rodada, aposta para virar.')
    expect(paper).toHaveTextContent('O Esperto: Administra na frente e cobre a diferença atrás.')
    expect(paper).toHaveTextContent('Uma rodada terminada no lucro. Abate 1.000 na hora.')
    expect(paper).toHaveTextContent('Completa a régua, paga de 8.000 a 10.000 Fichas e rende um acordo.')
    expect(paper).toHaveTextContent('Soma 20.000 à dívida.')
  })

  it('Esta luta with a boss: its rule, and what is at stake', async () => {
    const paper = await sheet(/^Esta luta A Dona da Casa$/, 'A Dona da Casa', { view: bossRun })
    expect(paper).toHaveTextContent('O dealer para no 18 em vez do 17.')
    expect(paper).toHaveTextContent('Apaga a dívida inteira.')
    expect(paper).toHaveTextContent('Acaba a run.')
  })

  it('Guardar e sair keeps the fight as it is', async () => {
    show({ told: mine })
    fireEvent.click(within(await open()).getByRole('button', { name: /^Guardar e sair/ }))
    await waitFor(() => expect(left).toHaveBeenCalledOnce())
    expect(acted).not.toHaveBeenCalled()
  })
})

describe('the offer', () => {
  const offer = () => screen.findByRole('region', { name: 'A casa oferece' })

  it('says in short what each card does: the whole rule is in the pause', async () => {
    show({ told: asked })
    for (const { card_id } of asked!.offer) expect(await offer()).toHaveTextContent(`Em resumo, ${card_id}`)
    expect(await offer()).not.toHaveTextContent('Regra de')
  })

  it('says what an improved card does better', async () => {
    const offered = asked!.offer.map((o, i) => (i ? o : { ...o, card_id: 'blackjack.gala_round+' }))
    show({ told: { ...asked!, offer: offered } })
    expect(within(await offer()).getAllByText(/^Melhorada: /)).toHaveLength(1)
    expect(await offer()).toHaveTextContent('Melhorada: paga 3 para 1.')
  })

  it('is on the table at once for who comes back to it, and the pause waits for it', async () => {
    show({ told: asked })
    const box = await offer()
    expect(within(box).getAllByRole('button', { name: /^Ficar com/ })).toHaveLength(2)
    expect(within(box).getAllByText('Dá para jogar agora.')).toHaveLength(2)
    expect(seal()).toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps one, once, and leaves when the server says it is mine', async () => {
    const me = userEvent.setup()
    const { rerender } = show({ told: asked })
    const keep = within(await offer()).getByRole('button', { name: 'Ficar com Bandeira branca' })
    await me.click(keep)
    await me.click(keep)
    expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'take_card', index: 1 })
    rerender({ told: taken })
    await waitFor(() => expect(screen.queryByRole('region', { name: 'A casa oferece' })).toBeNull())
    expect(seal()).toBeInTheDocument()
  })

  it('says which card does not serve now, and changes the cards once with a deal that lets me', async () => {
    const [, , , , first, second] = DUELS.duel_three
    const { rerender } = show({ told: first })
    const box = await offer()
    const useless = first!.offer.filter((o) => !o.playable).length
    expect(within(box).queryAllByText('Não serve agora.')).toHaveLength(useless)
    fireEvent.click(within(box).getByRole('button', { name: 'Trocar as cartas' }))
    expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'swap_cards' })
    rerender({ told: second })
    await waitFor(() => expect([...document.querySelectorAll('[data-card]')].map((c) => c.getAttribute('data-card'))).toEqual(second!.offer.map((o) => o.card_id)))
    expect(screen.queryByRole('button', { name: 'Trocar as cartas' })).toBeNull()
  })

  it('steps aside while I read my own cards', async () => {
    const { rerender } = show({ told: asked })
    await offer()
    rerender({ told: asked, reading: true })
    expect(screen.queryByRole('region', { name: 'A casa oferece' })).toBeNull()
    rerender({ told: asked, reading: false })
    expect(await offer()).toBeInTheDocument()
  })
})

describe('the strip', () => {
  it('shows what I owe for a moment when a fight opens, then leaves the table alone', async () => {
    show({ told: mine })
    expect(strip()).toHaveTextContent('12.000')
    expect(strip()).toHaveTextContent('de 50.000')
    await waitFor(() => expect(strip()).toBeNull())
  })

  it('says a step and the smaller debt, also to a screen reader', async () => {
    const { rerender } = show({ told: before })
    await waitFor(() => expect(strip()).toBeNull())
    gsap.globalTimeline.timeScale(1) // it is read at its own pace
    rerender({ told: stepped })
    await waitFor(() => expect(strip()).toHaveTextContent('Passo 1 de 10'))
    await waitFor(() => expect(strip()).toHaveTextContent('12.000'))
    expect(screen.getByRole('status', { name: 'A sua conta' })).toHaveTextContent('Passo 1 de 10. Você deve 12.000.')
    await waitFor(() => expect(strip()).toBeNull())
  })

  it('stays away from a view that has no step in it', async () => {
    const { rerender } = show({ told: mine })
    await waitFor(() => expect(strip()).toBeNull())
    rerender({ told: { ...mine! } })
    expect(strip()).toBeNull()
  })
})
