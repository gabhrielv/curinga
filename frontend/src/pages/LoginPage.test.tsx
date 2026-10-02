import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import { bodiesOf, envelope, me, mockApi } from '../test/api'
import { renderApp } from '../test/renderApp'
import { LoginPage } from './LoginPage'

function renderPage() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/entrar?next=/r/abc']}><LoginPage /></MemoryRouter>
    </QueryClientProvider>,
  )
}

async function signIn() {
  await userEvent.type(await screen.findByLabelText('Usuário'), 'ana_1')
  await userEvent.type(screen.getByLabelText('Senha'), 'certa1234')
  await userEvent.click(screen.getAllByRole('button', { name: 'Entrar' }).at(-1)!)
}

describe('LoginPage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows the translated error for wrong credentials', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ error: { INVALID_CREDENTIALS: { message: 'x' } } }), {
        status: 401, headers: { 'Content-Type': 'application/json' },
      })))
    renderPage()
    await userEvent.type(screen.getByLabelText('Usuário'), 'ana_1')
    await userEvent.type(screen.getByLabelText('Senha'), 'errada123')
    await userEvent.click(screen.getAllByRole('button', { name: 'Entrar' }).at(-1)!)
    expect(await screen.findByRole('alert')).toHaveTextContent('Usuário ou senha incorretos.')
  })

  it('validates the username shape before registering', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('tab', { name: 'Criar conta' }))
    await userEvent.type(screen.getByLabelText('Usuário'), 'a!')
    await userEvent.type(screen.getByLabelText('Senha'), 'curta')
    expect(screen.getAllByRole('button', { name: 'Criar conta' }).at(-1)).toBeDisabled()
  })

  it('goes back to the page that asked for a sign-in', async () => {
    mockApi({ 'GET /api/me': envelope('UNAUTHENTICATED', 401), 'POST /api/auth/login': me() })
    const router = renderApp('/entrar?next=/config')
    await signIn()
    expect(await screen.findByRole('heading', { name: 'Configurações' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/config')
  })

  it('never follows a next link to another site', async () => {
    mockApi({ 'GET /api/me': envelope('UNAUTHENTICATED', 401), 'POST /api/auth/login': me() })
    const router = renderApp('/entrar?next=//evil.example/steal')
    await signIn()
    expect(await screen.findByRole('heading', { name: 'Olá, ana_1' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
  })

  it('starts a new account in the language the visitor was reading', async () => {
    Object.defineProperty(window.navigator, 'language', { value: 'en-US', configurable: true })
    try {
      await i18n.changeLanguage('en')
      const fetch = mockApi({
        'GET /api/me': envelope('UNAUTHENTICATED', 401),
        'POST /api/auth/guest': me({ username: 'guest_7f3a', is_guest: true }), // the server default: pt-BR
        'PATCH /api/me': me({ username: 'guest_7f3a', is_guest: true, locale: 'en' }),
      })
      renderApp('/entrar')
      await userEvent.click(await screen.findByRole('button', { name: 'Play as guest' }))
      expect(await screen.findByRole('heading', { name: 'Hi, guest_7f3a' })).toBeInTheDocument()
      expect(await bodiesOf(fetch, 'PATCH /api/me')).toEqual([{ locale: 'en' }])
    } finally {
      Object.defineProperty(window.navigator, 'language', { value: 'pt-BR', configurable: true })
      await i18n.changeLanguage('pt-BR')
    }
  })

  it('lets anyone play as a guest', async () => {
    mockApi({ 'GET /api/me': envelope('UNAUTHENTICATED', 401), 'POST /api/auth/guest': me({ username: 'guest_7f3a', is_guest: true }) })
    renderApp('/entrar')
    await userEvent.click(await screen.findByRole('button', { name: 'Jogar como convidado' }))
    expect(await screen.findByRole('heading', { name: 'Olá, guest_7f3a' })).toBeInTheDocument()
  })

  it('has one primary action: the tabs are a switch, not two more gold buttons', async () => {
    renderPage()
    await screen.findByRole('tab', { name: 'Criar conta' })
    expect(document.querySelectorAll('[data-variant="primary"]')).toHaveLength(1)
    expect(screen.getByRole('tab', { name: 'Entrar' })).toHaveAttribute('aria-selected', 'true')
  })
})
