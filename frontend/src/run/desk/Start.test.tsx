import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../../design/motion'
import { ASCENSIONS, CREDITORS } from '../creditors'
import fixtures from '../dev/fixtures.json'
import { Start } from './Start'

vi.mock('../art', async (original) => {
  const art = await original<typeof import('../art')>()
  return { ...art, loadArt: async (creditor: string) => ({ desk: `desk-${creditor}`, page: 'p', left: null, cover: 'c', emblem: 'e', pen: 'n' }) }
})

const begun = vi.fn()
const show = async (open: { ascension: number; infinite: number }, busy = false) => {
  const me = userEvent.setup()
  render(<Start open={open} onBegin={begun} busy={busy} />)
  await screen.findByRole('heading', { name: 'A Casa' })
  return me
}

beforeEach(() => { setUserReducedMotion(true); begun.mockClear() })
afterEach(() => setUserReducedMotion(null))

describe('whom to owe', () => {
  it('knows the four creditors as the engine does', () => {
    expect(CREDITORS).toEqual(fixtures.catalog.creditors)
    expect(ASCENSIONS).toBe(fixtures.catalog.ascension.length)
  })

  it('goes round the four, each with their terms, and opens the account of the one in sight', async () => {
    const me = await show({ ascension: 0, infinite: 0 })
    const next = screen.getByRole('button', { name: 'Próximo credor' })
    const terms = () => screen.getByRole('group', { name: 'Condições' })
    expect(terms()).toHaveTextContent('50.000')
    await me.click(next)
    await screen.findByRole('heading', { name: 'O Banco' })
    expect(terms()).toHaveTextContent('60.000')
    await me.click(next)
    await screen.findByRole('heading', { name: 'A Sociedade' })
    await me.click(next)
    await screen.findByRole('heading', { name: 'O Agiota' })
    expect(terms()).toHaveTextContent('sem fim')
    expect(terms()).toHaveTextContent('1.500')
    await me.click(next)
    await screen.findByRole('heading', { name: 'A Casa' })
    await me.click(screen.getByRole('button', { name: 'Credor anterior' }))
    await screen.findByRole('heading', { name: 'O Agiota' })
    await me.click(screen.getByRole('button', { name: 'Abrir a conta' }))
    expect(begun).toHaveBeenCalledExactlyOnceWith({ creditor: 'agiota', ascension: 0, infinite: 0 })
  })

  it('does not ask twice while the account is being opened', async () => {
    await show({ ascension: 0, infinite: 0 }, true)
    expect(screen.getByRole('button', { name: 'Abrir a conta' })).toBeDisabled()
  })
})

describe('how hard', () => {
  it('says nothing of the Ascensão before the first win', async () => {
    await show({ ascension: 0, infinite: 0 })
    expect(screen.queryByRole('button', { name: /Ascensão/ })).toBeNull()
  })

  it('starts at the hardest I have, goes down, and is what the account opens with', async () => {
    const me = await show({ ascension: 3, infinite: 0 })
    await me.click(screen.getByRole('button', { name: 'Ascensão 3' }))
    const sheet = await screen.findByRole('dialog', { name: 'Ascensão 3' })
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(3)
    expect(sheet).toHaveTextContent('Vencer libera a Ascensão 4 e o título Vencedor A3.')
    expect(within(sheet).getByRole('button', { name: 'Mais difícil' })).toBeDisabled()
    await me.click(within(sheet).getByRole('button', { name: 'Mais fácil' }))
    expect(sheet).toHaveTextContent('Você já venceu esta.')
    await me.click(within(sheet).getByRole('button', { name: 'Usar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await me.click(screen.getByRole('button', { name: 'Abrir a conta' }))
    expect(begun).toHaveBeenCalledExactlyOnceWith({ creditor: 'casa', ascension: 2, infinite: 0 })
  })

  it('goes down to a run with nothing against me', async () => {
    const me = await show({ ascension: 1, infinite: 0 })
    await me.click(screen.getByRole('button', { name: 'Ascensão 1' }))
    const sheet = await screen.findByRole('dialog')
    await me.click(within(sheet).getByRole('button', { name: 'Mais fácil' }))
    expect(sheet).toHaveTextContent('Sem Ascensão')
    expect(sheet).toHaveTextContent('A run como ela é, sem nada contra você.')
    expect(within(sheet).getByRole('button', { name: 'Mais fácil' })).toBeDisabled()
  })

  it('goes on into the Infinito, on top of the tenth', async () => {
    const me = await show({ ascension: 10, infinite: 2 })
    await me.click(screen.getByRole('button', { name: 'Infinito 2' }))
    const sheet = await screen.findByRole('dialog', { name: 'Infinito 2' })
    expect(sheet).toHaveTextContent('Mais 2 complicações sorteadas')
    expect(sheet).toHaveTextContent('Vencer libera o Infinito 3 e o título Vencedor ∞2.')
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(10)
    await me.click(within(sheet).getByRole('button', { name: 'Usar' }))
    await me.click(await screen.findByRole('button', { name: 'Abrir a conta' }))
    expect(begun).toHaveBeenCalledExactlyOnceWith({ creditor: 'casa', ascension: 10, infinite: 2 })
  })
})
