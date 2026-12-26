import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { me, mockApi } from '../test/api'
import { renderApp } from '../test/renderApp'
import { localStatus, type LocalStatus } from './status'

vi.mock('./flag', () => ({ LOCAL: true }))
const reload = vi.hoisted(() => vi.fn())
vi.mock('../app/reload', () => ({ reload }))

const be = (state: Partial<LocalStatus>) => act(() => localStatus.setState(state))
const retry = vi.fn()

beforeEach(() => {
  retry.mockClear()
  reload.mockClear()
  localStatus.setState({ phase: 'ready', progress: 1, saving: true, retry })
  mockApi({ 'GET /api/me': me({ username: 'Você', is_guest: false }), 'GET /api/runs/current': null })
})

describe('the game in the browser, around its pages', () => {
  it('shows the hub while Python loads, and what is left anywhere else', async () => {
    be({ phase: 'loading', progress: 0.42 })
    const router = renderApp('/')
    expect(await screen.findByRole('heading', { name: 'Sente-se à mesa' })).toBeInTheDocument()
    await act(() => router.navigate('/config'))
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42')
    expect(screen.getByText('Baixando o jogo: 42%')).toBeInTheDocument()
    be({ progress: 1 })
    expect(screen.getByText('Embaralhando as cartas')).toBeInTheDocument()
    be({ phase: 'ready' })
    expect(await screen.findByRole('heading', { name: 'Configurações' })).toBeInTheDocument()
  })

  it.each([
    ['elsewhere', 'O jogo está aberto em outra aba', 'Jogar nesta aba'],
    ['failed', 'O jogo não carregou', 'Tentar de novo'],
  ] as const)('%s: says so and offers a way on', async (phase, title, button) => {
    be({ phase })
    renderApp('/')
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Sente-se à mesa' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: button }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('a newer save asks for the newer page', async () => {
    be({ phase: 'outdated' })
    renderApp('/run')
    expect(await screen.findByRole('heading', { name: 'Há uma versão nova do jogo' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Recarregar' }))
    expect(reload).toHaveBeenCalledOnce()
    expect(retry).not.toHaveBeenCalled()
  })

  it('says that the game is not being saved, and may be put away', async () => {
    be({ saving: false })
    renderApp('/')
    expect(await screen.findByText(/Este navegador não está salvando o jogo/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }))
    expect(screen.queryByText(/não está salvando/)).toBeNull()
  })
})
