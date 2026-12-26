import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRoomStore } from '../stores/room'
import { bodiesOf, me, mockApi } from '../test/api'
import { FakeSocket } from '../test/fakeSocket'
import { renderApp } from '../test/renderApp'
import { localStatus } from './status'

vi.mock('./flag', () => ({ LOCAL: true }))

const ME = me({ username: 'Você', is_guest: false })
const TOKEN = 'T'.repeat(43)
const CONFIG = { game: 'blackjack', seats: 2, total_rounds: 10, events_mode: 'random', chosen_events: [], fill_with_bots: true }
const LOBBY = [{ user_id: ME.id, name: 'Você', connected: true }, null]
const room = (over: Record<string, unknown> = {}) => ({
  type: 'room_state',
  room: { id: 'room-1', game: 'blackjack', host_id: ME.id, closed: false, config: CONFIG, lobby: [null, null], members: [], match: null, ...over },
})
const RESULT = { winners: [1], scores: { 0: 900, 1: 1100 }, seats: ['Você', 'Bot 1'] }

beforeEach(() => {
  localStorage.clear()
  FakeSocket.instances = []
  vi.stubGlobal('WebSocket', FakeSocket)
  localStatus.setState({ phase: 'ready', progress: 1, saving: true })
})
afterEach(() => {
  act(() => useRoomStore.getState().disconnect())
  vi.unstubAllGlobals()
})

async function atTheTable(path: string | { pathname: string; state: unknown }) {
  const router = renderApp(path as string)
  await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
  const socket = FakeSocket.instances[0]!
  act(() => socket.open())
  return { router, socket }
}

describe('the hub', () => {
  it('greets with no name and invites nobody', async () => {
    mockApi({ 'GET /api/me': ME, 'GET /api/runs/current': null })
    renderApp('/')
    expect(await screen.findByRole('heading', { name: 'Sente-se à mesa' })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Nova run' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Configurações' })).toHaveAttribute('href', '/config')
    expect(screen.queryByText(/amigos|link|Criar sala|Olá/)).toBeNull()
  })

  it('lets me play before it knows of a run going on', async () => {
    localStatus.setState({ phase: 'loading', progress: 0 })
    mockApi({ 'GET /api/me': () => new Promise(() => {}), 'GET /api/runs/current': () => new Promise(() => {}) })
    renderApp('/')
    expect(await screen.findByRole('link', { name: 'Jogar' })).toHaveAttribute('href', '/run')
  })

  it('makes a match and has it begin at once', async () => {
    const fetch = mockApi({ 'GET /api/me': ME, 'GET /api/runs/current': null, 'GET /api/events': [], 'POST /api/rooms': { room_id: 'x', token: TOKEN, url: '' } })
    const router = renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Escolher o jogo' }))
    expect(screen.queryByLabelText('Completar com bots')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Jogar' }))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/r/${TOKEN}`))
    expect(await bodiesOf(fetch, 'POST /api/rooms')).toMatchObject([{ config: { fill_with_bots: true } }])
    expect(router.state.location.state).toEqual({ start: true })
  })

  it('takes me back to the match I left, while it lasts', async () => {
    localStorage.setItem('curinga.table', TOKEN)
    const known = { room_id: 'x', game: 'chess', host_name: 'Você', seats_total: 2, seats_taken: 1, match_in_progress: true }
    mockApi({ 'GET /api/me': ME, 'GET /api/runs/current': null, [`GET /api/rooms/${TOKEN}`]: known })
    const router = renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Continuar a partida: Xadrez' }))
    expect(router.state.location).toMatchObject({ pathname: `/r/${TOKEN}`, state: null })
  })
})

describe('a match', () => {
  beforeEach(() => void mockApi({ 'GET /api/me': ME }))

  it('sits me down and starts, once', async () => {
    const { router, socket } = await atTheTable({ pathname: `/r/${TOKEN}`, state: { start: true } })
    act(() => socket.receive(room()))
    await waitFor(() => expect(socket.sent.slice(1)).toEqual([{ type: 'take_seat', seat: 0 }, { type: 'start_match' }]))
    act(() => socket.receive(room({ lobby: LOBBY })))
    expect(socket.sent).toHaveLength(3)
    expect(router.state.location.state).toBeNull() // a reload does not start another
    expect(localStorage.getItem('curinga.table')).toBe(TOKEN)
  })

  it('that is over offers another, its rules, and the way out, and nothing of a room of friends', async () => {
    const { socket } = await atTheTable(`/r/${TOKEN}`)
    act(() => socket.receive(room({ lobby: LOBBY })))
    act(() => socket.receive({ type: 'match_over', match_id: 'm', result: RESULT, seed: 'ab', commit: 'cd' }))
    const podium = (await screen.findByRole('heading', { name: 'Pódio' })).parentElement!
    expect(within(podium).queryByText(/verificada|Seed/)).toBeNull()
    for (const gone of [/Link da sala/, /Levantar/, /Encerrar/, /Livre/]) expect(screen.queryByText(gone)).toBeNull()
    expect(screen.getByRole('link', { name: 'Voltar ao início' })).toHaveAttribute('href', '/')
    await userEvent.click(screen.getByRole('button', { name: 'Mudar as regras' }))
    await userEvent.selectOptions(screen.getByLabelText('Rodadas'), '15')
    await userEvent.click(screen.getByRole('button', { name: 'Jogar' }))
    expect(socket.sent.slice(1)).toEqual([
      { type: 'update_config', config: { ...CONFIG, total_rounds: 15 } }, { type: 'start_match' },
    ])
  })

  it('that did not outlive an update says so', async () => {
    const { socket } = await atTheTable(`/r/${TOKEN}`)
    act(() => socket.receive(room()))
    expect(await screen.findByText('A partida que estava aqui já acabou.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Jogar de novo' }))
    expect(socket.sent.slice(1)).toEqual([{ type: 'take_seat', seat: 0 }, { type: 'start_match' }])
  })

  it('that is gone for good leads home', async () => {
    const { socket } = await atTheTable(`/r/${TOKEN}`)
    act(() => socket.receive({ type: 'error', error: { ROOM_NOT_FOUND: { message: 'x' } } }))
    expect(await screen.findByText('A partida que estava aqui já acabou.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Voltar ao início' })).toHaveAttribute('href', '/')
  })
})

describe('the settings', () => {
  const agent = (userAgent: string, maxTouchPoints: number) => {
    const real = window.navigator
    vi.stubGlobal('navigator', new Proxy(real, {
      get: (_, name) => (name === 'userAgent' ? userAgent : name === 'maxTouchPoints' ? maxTouchPoints : Reflect.get(real, name, real)),
    }))
  }
  const kept = 'O jogo fica salvo neste navegador. Limpar os dados do site apaga tudo.'
  const week = 'O iPhone pode apagar o jogo salvo depois de uma semana sem jogar.'
  beforeEach(() => void mockApi({ 'GET /api/me': ME }))

  it('says where the game is kept, and has no account to leave', async () => {
    renderApp('/config')
    expect(await screen.findByText(kept)).toBeInTheDocument()
    expect(screen.queryByText(week)).toBeNull()
    expect(screen.getByLabelText('Idioma')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Sair|Salvar conta/ })).toBeNull()
  })

  it.each([
    ['iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5, true],
    ['an iPad, which says it is a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5, true],
    ['a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0, false],
    ['Android', 'Mozilla/5.0 (Linux; Android 15; Pixel 7)', 5, false],
  ] as const)('%s', async (_, userAgent, touches, warned) => {
    agent(userAgent, touches)
    renderApp('/config')
    await screen.findByText(kept)
    expect(screen.queryByText(week) !== null).toBe(warned)
  })
})

it('there is no page to sign in', async () => {
  mockApi({ 'GET /api/me': ME })
  renderApp('/entrar')
  await screen.findByRole('link', { name: 'Configurações' })
  expect(screen.queryByLabelText('Senha')).toBeNull()
})
