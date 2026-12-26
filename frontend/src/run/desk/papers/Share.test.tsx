import { waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { RunAction } from '../../../net/protocol'
import { acted, button, deal, onPaper, paper, play, still } from './testkit'

vi.mock('../../art', async (original) => (await import('./pictures')).withoutPictures(original))
still()

const both: RunAction[] = [{ kind: 'share', index: 0 }, { kind: 'share', index: 1 }]
const deals = [deal(1, 'tip', { price: 'loss_1500' }), deal(2, 'coupon'), deal(3, 'encore', { style: 'aside', bought: true })]

describe('my share of a boss', () => {
  it('is Fichas and a deal', async () => {
    const me = await play([onPaper('share', { fichas: 15_000 }, { deals, legal: both })])
    const folder = await paper('A sua parte')
    expect(folder).toHaveTextContent('saiu da mesa. Escolha uma.')
    await me.click(button(folder, '15.000 Fichas e um acordo raro ou lendário'))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'share', index: 0 }))
  })

  it('or every deal of mine clean', async () => {
    const me = await play([onPaper('share', {}, { deals, legal: both })])
    await me.click(button(await paper('A sua parte'), 'Limpar todos os acordos 2 acordos não pedem mais nada em troca'))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'share', index: 1 }))
  })

  it('has nothing to clean when none asks for anything', async () => {
    await play([onPaper('share', {}, { deals: [deals[1]!], legal: both.slice(0, 1) })])
    expect(button(await paper('A sua parte'), 'Limpar todos os acordos nenhum acordo seu pede algo em troca')).toBeDisabled()
  })
})
