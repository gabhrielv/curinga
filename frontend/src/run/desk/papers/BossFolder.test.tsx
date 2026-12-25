import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { RunView } from '../../../net/protocol'
import { views } from '../../dev/stories'
import { acted, button, paper, play, still } from './testkit'

vi.mock('../../art', async (original) => (await import('./pictures')).withoutPictures(original))
still()

const map = views.map!
const before = (asks: number, desk: Partial<RunView> = {}) => ({
  ...map, open: ['boss'], debt: 12_000, ...desk, map: map.map.map((stop) => (stop.id === 'boss' ? { ...stop, asks } : stop)),
}) as RunView

describe('the boss\'s folder', () => {
  it('says who, the rule, what I can still ask for, and what is at stake', async () => {
    const me = await play([before(3)])
    await me.click(screen.getByRole('button', { name: /^Boss: O Crupiê de Ferro/ }))
    const folder = await paper('O Crupiê de Ferro')
    expect(folder).toHaveTextContent('Você deve 12.000. Dá para pedir 3 cartas.')
    expect(folder).toHaveTextContent('Vencer apaga a dívida.')
    expect(folder).toHaveTextContent('Perder acaba a run.')
    await me.click(button(folder, 'Apostar a vida'))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'go', stop: 'boss' }))
  })

  it('counts one card as one, and none in words', async () => {
    const me = await play([before(1), before(0, { debt: 0 })])
    const boss = screen.getByRole('button', { name: /^Boss:/ })
    await me.click(boss)
    expect(await paper(/./)).toHaveTextContent('Dá para pedir 1 carta.')
    await me.click(button(await paper(/./), 'Apostar a vida'))
    await waitFor(() => expect(screen.getByTestId('debt')).toHaveTextContent('nada'))
    await me.click(boss)
    expect(await paper(/./)).toHaveTextContent('Você deve nada. Não dá para pedir nenhuma carta.')
  })

  it('may be read long before I get there', async () => {
    const me = await play([map])
    await me.click(screen.getByRole('button', { name: /^Boss:/ }))
    const folder = await paper('O Crupiê de Ferro')
    expect(within(folder).queryByRole('button', { name: 'Apostar a vida' })).toBeNull()
    await me.click(button(folder, 'Voltar'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
