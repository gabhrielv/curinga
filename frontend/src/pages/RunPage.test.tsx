import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../design/motion'
import blackjackViews from '../games/blackjack/fixtures/views.json'
import chessDuels from '../games/chess/fixtures/duels.json'
import type { MatchView, RunView } from '../net/protocol'
import { useRewardStore } from '../rewards/store'
import { story, views } from '../run/dev/stories'
import { useRunStore } from '../stores/run'
import { bodiesOf, envelope, me, mockApi } from '../test/api'
import { FakeSocket } from '../test/fakeSocket'
import { renderApp } from '../test/renderApp'

// no WebGL here: the 21 is the DOM table and chess the flat board
vi.mock('../design/webgl', () => ({ hasWebGL2: () => false }))
vi.mock('../run/art', async (original) => (await import('../run/desk/papers/pictures')).withoutPictures(original))
vi.setConfig({ testTimeout: 20_000 })

const SEED = '00'.repeat(16)
// SHA-256(16 zero bytes || "match-1"), as the backend commits it
const COMMIT = '4b18f951572b27117c9b0b227b27e84abead9eed760bde02ad1dcbdbc0afa75a'
const PROGRESS = { ascension: 2, infinite: 0, titles: [], bosses: {} }
const CREATED = { id: 'match-1', creditor: 'casa', ascension: 2, infinite: 0, act: 1, floor: 0, debt: 0, limit: 50_000, commit: COMMIT }

type Views = Record<string, { views: MatchView[] }>
const duel21 = (name: string) => (blackjackViews as unknown as Views)[name]!.views
const duelChess = (name: string) => (chessDuels as unknown as Views)[name]!.views

let version = 0
const runView = (view: RunView) => ({ type: 'run_view', run: { id: 'match-1', version: ++version, commit: COMMIT, view } })
const fightView = (id: string, view: MatchView, at = 0) => ({ type: 'match_view', match_id: id, version: at, seat: 0, deadlines: {}, clock_started_at: null, view })
const change = (view: RunView, changes: Partial<RunView>) => ({ ...view, ...changes }) as RunView

/** The first floor's fight of a game, I am at it. */
const fighting = (game: string) => {
  const map = views.map!, stop = map.map.find((s) => s.floor === 1 && s.game === game) ?? map.map.find((s) => s.game === game)!
  return { stop, view: change(map, { phase: 'fight', path: [stop.id], open: [], legal: [] }) }
}

const last = () => FakeSocket.instances.at(-1)!
async function enter(routes: Record<string, unknown> = {}, who: Record<string, unknown> = {}) {
  const fetch = mockApi({ 'GET /api/me': me(who), 'GET /api/runs/progress': PROGRESS, ...routes })
  const router = renderApp('/run')
  await waitFor(() => expect(FakeSocket.instances.length).toBeGreaterThan(0))
  act(() => last().open())
  return { fetch, router, user: userEvent.setup() }
}
const tell = (...messages: unknown[]) => act(() => { for (const message of messages) last().receive(message) })
const table = () => screen.findByRole('button', { name: 'Pausar e ver a conta' }, TABLE)
const desk = () => document.querySelector('.desk')!.parentElement!
const paper = (name: string) => screen.findByRole('dialog', { name }, { timeout: 5000 })

beforeEach(() => {
  version = 0
  FakeSocket.instances = []
  vi.stubGlobal('WebSocket', FakeSocket)
  setUserReducedMotion(true)
})
afterEach(() => {
  act(() => useRunStore.getState().disconnect())
  useRewardStore.getState().reset()
  setUserReducedMotion(null)
  vi.unstubAllGlobals()
})

/** A table's code is fetched the first time it is played: on a busy machine that takes more than the usual second. */
const TABLE = { timeout: 10_000 }

describe('a run that begins', () => {
  const noRun = { type: 'error', error: { RUN_NOT_FOUND: { message: 'no run' } } }
  async function begin(who: Record<string, unknown> = {}, routes: Record<string, unknown> = {}) {
    const page = await enter({ 'POST /api/runs': CREATED, ...routes }, who)
    tell(noRun)
    await page.user.click(await screen.findByRole('button', { name: 'Abrir a conta' }))
    await waitFor(() => expect(FakeSocket.instances).toHaveLength(2))
    // whom I owe stays on the desk until the run is here: no empty moment
    expect(screen.getByRole('heading', { name: 'A Casa' })).toBeInTheDocument()
    act(() => last().open())
    tell(runView(views.blessing!))
    return page
  }

  it('asks whom I will owe, opens the account and hands me its courtesy', async () => {
    const { fetch } = await begin()
    await paper('Para começar')
    expect(await bodiesOf(fetch, 'POST /api/runs')).toEqual([{ creditor: 'casa', ascension: 2, infinite: 0 }])
    expect(last().sent).toContainEqual({ type: 'join_run' })
  })

  it('says why it could not begin, and lets me try again', async () => {
    const { user } = await enter({ 'POST /api/runs': envelope('RATE_LIMITED', 429) })
    tell(noRun)
    await user.click(await screen.findByRole('button', { name: 'Abrir a conta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Muitas tentativas')
    expect(screen.getByRole('button', { name: 'Abrir a conta' })).toBeEnabled()
  })

  it('goes to the run I began on another device meanwhile', async () => {
    const { user } = await enter({ 'POST /api/runs': envelope('RUN_ACTIVE', 409) })
    tell(noRun)
    await user.click(await screen.findByRole('button', { name: 'Abrir a conta' }))
    await waitFor(() => expect(FakeSocket.instances).toHaveLength(2))
    act(() => last().open())
    tell(runView(views.map!))
    expect(await screen.findByTestId('debt')).toBeInTheDocument()
  })

  describe("a guest's", () => {
    const guest = { is_guest: true, username: 'guest_1' }

    it('is offered an account once, which may be refused', async () => {
      const { user } = await begin(guest)
      await paper('Para começar')
      expect(screen.queryByText('Esta run fica neste navegador')).toBeNull()
      tell(runView(views.map!))
      const offer = await paper('Esta run fica neste navegador')
      await user.click(within(offer).getByRole('button', { name: 'Agora não' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      tell(runView(change(views.map!, { fichas: 1 })))
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('becomes the account\'s, and it is the same one', async () => {
      const { user, fetch } = await begin(guest, { 'POST /api/auth/upgrade': me({ username: 'ana_nova' }) })
      await paper('Para começar')
      tell(runView(views.map!))
      await user.click(within(await paper('Esta run fica neste navegador')).getByRole('button', { name: 'Criar conta' }))
      const form = await paper('Criar conta'), create = within(form).getByRole('button', { name: 'Criar conta' })
      expect(create).toBeDisabled()
      await user.type(within(form).getByLabelText('Usuário'), 'ana_nova')
      await user.type(within(form).getByLabelText('Senha'), 'curta')
      expect(create).toBeDisabled()
      await user.type(within(form).getByLabelText('Senha'), '-senha{Enter}')
      await user.click(within(await paper('Run guardada')).getByRole('button', { name: 'Voltar ao livro' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(await bodiesOf(fetch, 'POST /api/auth/upgrade')).toEqual([{ username: 'ana_nova', password: 'curta-senha' }])
      expect(FakeSocket.instances).toHaveLength(2) // the run did not begin or join again
      expect(useRunStore.getState().run?.id).toBe('match-1')
    })

    it('says on the same paper when the name is taken', async () => {
      const { user } = await begin(guest, { 'POST /api/auth/upgrade': envelope('USERNAME_TAKEN', 409) })
      tell(runView(views.map!))
      await user.click(within(await paper('Esta run fica neste navegador')).getByRole('button', { name: 'Criar conta' }))
      const form = await paper('Criar conta')
      await user.type(within(form).getByLabelText('Usuário'), 'ana_nova')
      await user.type(within(form).getByLabelText('Senha'), 'senha-boa')
      await user.click(within(form).getByRole('button', { name: 'Criar conta' }))
      expect(await within(form).findByRole('alert')).toHaveTextContent('já existe')
    })
  })

  it('offers nothing to who has an account, or to a guest whose run was already going on', async () => {
    await begin()
    tell(runView(views.map!))
    await screen.findByTestId('debt')
    expect(screen.queryByText('Esta run fica neste navegador')).toBeNull()
  })
})

it("a guest's run already going on asks for no account", async () => {
  await enter({}, { is_guest: true })
  tell(runView(views.map!))
  await screen.findByTestId('debt')
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(screen.queryByRole('dialog')).toBeNull()
})

describe('between the desk and the table', () => {
  it('walks to the stop, then opens the table over the desk; the end brings me back to its account', async () => {
    const { user } = await enter()
    const { stop, view } = fighting('blackjack')
    tell(runView(views.map!))
    await screen.findByTestId('debt')
    tell(runView(view), fightView('m1', duel21('duel_won')[0]!))
    await table()
    expect(desk()).toHaveAttribute('inert') // still there, under the table
    expect(screen.getByText(/O Cauteloso|A Cautelosa|Cauteloso/)).toBeInTheDocument()
    const played = duel21('duel_won').at(-1)!
    const [, after] = story('win')
    tell(runView(change(after!, { path: view.path })), fightView('m1', played, 5))
    expect(desk()).toHaveAttribute('inert') // the end is the table's to tell
    await user.click(await screen.findByRole('button', { name: 'Ver a conta' }, { timeout: 10_000 }))
    expect(desk()).not.toHaveAttribute('inert')
    await paper('Você venceu')
    expect(stop.id).toBe(view.path[0])
  })

  it('goes straight to the table when I come back in the middle of a fight', async () => {
    await enter()
    const { view, stop } = fighting('chess')
    tell(runView(view), fightView('m1', duelChess('duel')[0]!))
    await table()
    expect(document.querySelector('.chess-opp .who')).not.toHaveTextContent('IA')
    expect(stop.foes).toHaveLength(1)
  })

  it('sends what I decide at the table, and leaves the fight as it is', async () => {
    const { user, router } = await enter()
    const { view } = fighting('blackjack')
    const at = duel21('duel_won').find((v) => v.phase === 'playing' && (v.you as { legal: string[] }).legal.includes('stand')) ?? duel21('duel_three').at(-1)!
    tell(runView(view), fightView('m1', at, 3))
    await table()
    await user.click(await screen.findByRole('button', { name: 'Parar' }))
    expect(last().sent.at(-1)).toMatchObject({ type: 'intent', match_id: 'm1', expected_version: 3, action: { kind: 'stand' } })
    await user.click(await table())
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Guardar e sair' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })

  it('tells a draw with a boss on the desk before the next fight opens', async () => {
    const { user } = await enter()
    const { view } = fighting('blackjack')
    const settled = { stop: 'boss', result: 'draw', asked: 0, steps: 4, debt: 0, after: 0, fichas: 0, lines: [] } as unknown as RunView['settled']
    const boss = change(view, { path: ['boss'], settled })
    tell(runView(boss), fightView('m1', duel21('duel_won')[0]!))
    await table()
    // the same account as the last draw's: still a draw to be told
    tell(runView(change(boss, {})), fightView('m1', duel21('duel_won').at(-1)!, 5), fightView('m2', duel21('duel_lost')[0]!))
    await user.click(await screen.findByRole('button', { name: 'Ver a conta' }, { timeout: 10_000 }))
    const account = await paper('Empate')
    expect(screen.queryByRole('button', { name: 'Pausar e ver a conta' })).toBeNull()
    await waitFor(() => expect(within(account).getByRole('button')).toBeEnabled())
    await user.click(within(account).getByRole('button'))
    await table()
    expect(useRunStore.getState().fight?.id).toBe('m2')
  })
})

describe('the end', () => {
  it('a run given up is collected; its seed is checked here; and the same creditor lends again', async () => {
    const { user, fetch } = await enter({ 'POST /api/runs/current/abandon': new Response(null, { status: 204 }) })
    tell(runView(change(views.map!, { creditor: 'banco' })))
    await screen.findByTestId('debt')
    await user.click(screen.getByRole('button', { name: 'Pausa da run' }))
    await user.click(within(await paper('A run')).getByRole('button', { name: 'Abandonar a run' }))
    await user.click(within(await paper('Abandonar a run?')).getByRole('button', { name: 'Abandonar' }))
    await waitFor(() => expect(fetch.mock.calls.filter(([r]) => new URL(r.url).pathname === '/api/runs/current/abandon')).toHaveLength(1))
    tell({ type: 'run_over', result: { won: false, act: 1, floor: 0, debt: 0 }, seed: SEED, commit: COMMIT })
    await screen.findByRole('heading', { name: 'Cobrado' }, { timeout: 8000 })
    expect(await screen.findByText('Run conferida no seu navegador')).toBeInTheDocument()
    expect(screen.getByText(SEED)).toBeInTheDocument()
    const again = screen.getByRole('button', { name: 'Dever de novo' })
    await waitFor(() => expect(again.closest('[inert]')).toBeNull()) // the cover has fallen
    await user.click(again)
    expect(await screen.findByRole('heading', { name: 'O Banco' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Abrir a conta' })).toBeInTheDocument()
  })
})

describe('trouble', () => {
  it('tells what the server refused, and it can be put away', async () => {
    const { user } = await enter()
    tell(runView(views.map!), { type: 'error', error: { STALE_ACTION: { message: 'old' } } })
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('A mesa mudou')
    await user.click(within(alert).getByRole('button', { name: 'Fechar aviso' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says when the server cannot be reached, and tries again on demand', async () => {
    const { user } = await enter()
    act(() => useRunStore.setState({ status: 'unreachable' }))
    await user.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    expect(FakeSocket.instances).toHaveLength(2)
  })

  it('sends a session that ended to the sign-in, and back here after', async () => {
    await enter()
    act(() => useRunStore.setState({ closeCode: 4401 }))
    expect(await screen.findByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/entrar?next=%2Frun')
  })
})
