import { waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { acted, button, nameOf, onPaper, paper, play, still } from './testkit'

vi.mock('../../art', async (original) => (await import('./pictures')).withoutPictures(original))
still()

describe('a fight lost with Começar de novo', () => {
  it('may be played again, and says what accepting it costs', async () => {
    const me = await play([onPaper('lost_fight', { debt: 32_000, over: false })])
    const slip = await paper('Você perdeu')
    expect(slip).toHaveTextContent(`${nameOf('fresh_start')} deixa jogar esta luta outra vez`)
    expect(slip).toHaveTextContent('Aceitar a derrota leva a dívida a 32.000.')
    await me.click(button(slip, 'Jogar de novo'))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'again' }))
  })

  it('or accepted, but never by Escape', async () => {
    const me = await play([onPaper('lost_fight', { debt: 51_000, over: true })])
    const slip = await paper('Você perdeu')
    expect(slip).toHaveTextContent('Aceitar a derrota acaba a run.')
    await me.keyboard('{Escape}')
    expect(acted).not.toHaveBeenCalled()
    await me.click(button(slip, 'Aceitar a derrota'))
    await waitFor(() => expect(acted).toHaveBeenCalledExactlyOnceWith({ kind: 'accept' }))
  })
})
