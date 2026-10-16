import { screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../design/motion'
import { i18n } from '../i18n'
import { envelope, me, mockApi } from '../test/api'
import { renderApp } from '../test/renderApp'

describe('app shell', () => {
  afterEach(async () => {
    vi.unstubAllGlobals()
    setUserReducedMotion(null)
    await i18n.changeLanguage('pt-BR')
  })

  it('sends signed-out players to the sign-in page, remembering where they were going', async () => {
    mockApi({ 'GET /api/me': envelope('UNAUTHENTICATED', 401) })
    const router = renderApp('/config')
    expect(await screen.findByRole('heading', { name: 'Entrar na mesa' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/entrar')
    expect(router.state.location.search).toBe('?next=%2Fconfig')
  })

  it('speaks the language of the account, down to <html lang>', async () => {
    mockApi({ 'GET /api/me': me({ locale: 'en' }) })
    renderApp('/')
    expect(await screen.findByRole('heading', { name: 'Hi, ana_1' })).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('en')
  })

  it('applies the account reduce-motion setting', async () => {
    mockApi({ 'GET /api/me': me({ settings: { reduced_motion: true } }) })
    renderApp('/')
    await screen.findByRole('heading', { name: 'Olá, ana_1' })
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-reduced-motion'))
  })

  it('draws the Salle Privée room and offers a skip link to the content', async () => {
    mockApi({ 'GET /api/me': me() })
    renderApp('/')
    await screen.findByRole('heading', { name: 'Olá, ana_1' })
    expect(screen.getByTestId('salle-room')).toBeInTheDocument()
    expect(screen.queryByTestId('crt-overlay')).toBeNull()
    expect(screen.getByRole('link', { name: 'Pular para o conteúdo' })).toHaveAttribute('href', '#main')
  })

  it('draws every chip value once for the whole page, so each chip on it is a cheap reference', async () => {
    mockApi({ 'GET /api/me': me() })
    renderApp('/')
    await screen.findByRole('heading', { name: 'Olá, ana_1' })
    expect(document.querySelectorAll('symbol[id^="chip-"]')).toHaveLength(10)
  })

  it('answers an unknown address with a way back', async () => {
    mockApi({ 'GET /api/me': me() })
    renderApp('/nada-aqui')
    expect(await screen.findByRole('heading', { name: 'Página não encontrada' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Voltar ao início' })).toHaveAttribute('href', '/')
  })
})
