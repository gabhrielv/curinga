import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../design/motion'
import { bodiesOf, me, mockApi } from '../test/api'
import { renderApp } from '../test/renderApp'

describe('SettingsPage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    setUserReducedMotion(null)
  })

  it('saves each preference as the player changes it', async () => {
    const fetch = mockApi({
      'GET /api/me': me(),
      'PATCH /api/me': async (request: Request) => me({ settings: ((await request.json()) as { settings: object }).settings }),
    })
    renderApp('/config')
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Reduzir animações' }))
    await waitFor(async () => expect(await bodiesOf(fetch, 'PATCH /api/me')).toEqual([{ settings: { reduced_motion: true } }]))
    expect(await screen.findByRole('checkbox', { name: 'Reduzir animações' })).toBeChecked()
  })

  it('warns guests that signing out loses the account, and offers to save it', async () => {
    mockApi({ 'GET /api/me': me({ username: 'guest_7f3a', is_guest: true }) })
    renderApp('/config')
    expect(await screen.findByText('Convidados perdem a conta ao sair. Salve a conta antes para manter seu progresso.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Salvar sua conta' })).toBeInTheDocument()
    expect(screen.getByLabelText('Usuário')).toBeInTheDocument()
    expect(screen.getByLabelText('Senha')).toBeInTheDocument()
  })

  it('signs out to a plain sign-in page, so the next sign-in does not come back here', async () => {
    mockApi({ 'GET /api/me': me(), 'POST /api/auth/logout': new Response(null, { status: 204 }) })
    const router = renderApp('/config')
    await userEvent.click(await screen.findByRole('button', { name: 'Sair' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'))
    expect(router.state.location.search).toBe('')
  })
})
