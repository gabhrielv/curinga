/** What the papers' tests share: the desk played on recorded views, and the words on it. */

import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { setUserReducedMotion } from '../../../design/motion'
import ptBR from '../../../i18n/pt-BR.json'
import type { ContractPaper, EventPaper, RestPaper, RunAction, RunDeal, RunView, ShopPaper } from '../../../net/protocol'
import { Played } from '../../dev/Played'
import { views } from '../../dev/stories'

export const acted = vi.fn<(action: RunAction) => void>()

// what is told is given time to be read, in tests too
configure({ asyncUtilTimeout: 4000 })
vi.setConfig({ testTimeout: 15_000 })
/** Anywhere on the desk: whatever is being told goes to its end. */
export const tap = () => fireEvent.pointerDown(document.body)

export function still() {
  beforeEach(() => { setUserReducedMotion(true); acted.mockClear() })
  afterEach(() => setUserReducedMotion(null))
}

/** The desk with these views told one after the other. */
export async function play(told: RunView[], props: Partial<Parameters<typeof Played>[0]> = {}) {
  const me = userEvent.setup()
  render(<Played views={told} onAct={acted} {...props} />)
  await waitFor(() => expect(document.querySelector('.desk-stage')).not.toBeNull())
  return me
}

type Papers = { deal: ContractPaper; shop: ShopPaper; rest: RestPaper; event: EventPaper; share: { fichas: number }; lost_fight: { debt: number; over: boolean } }
/** One of the server's views, with something else on its paper or its desk. */
export function onPaper<K extends keyof Papers>(phase: K, paper: Partial<Papers[K]> = {}, desk: Partial<RunView> = {}): RunView {
  const view = views[phase]!
  return { ...view, ...desk, phase, paper: { ...view.paper, ...paper } } as RunView
}

export const deal = (uid: number, benefit: string, more: Partial<RunDeal> = {}): RunDeal =>
  ({ uid, benefit, price: null, style: null, bought: false, off: false, break_cost: 0, ...more })

const words = ptBR.run
export const nameOf = (benefit: string) => words.benefits[benefit as keyof typeof words.benefits].name
export const priceOf = (price: string) => words.prices[price as keyof typeof words.prices]
export const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)
export const money = (amount: number) => new Intl.NumberFormat('pt-BR').format(amount)

export const paper = (name: string | RegExp) => screen.findByRole('dialog', { name })
export const button = (on: HTMLElement, name: string | RegExp) => within(on).getByRole('button', { name })
export const debt = () => screen.getByTestId('debt').textContent
