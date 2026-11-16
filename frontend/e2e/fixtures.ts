import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test'

/** Another browser for the same project (desktop or phone), with its own cookies. */
export async function newPlayer(browser: Browser, testInfo: TestInfo): Promise<BrowserContext> {
  const use = testInfo.project.use
  return browser.newContext({
    baseURL: use.baseURL, ignoreHTTPSErrors: true, locale: 'pt-BR', viewport: use.viewport,
    isMobile: use.isMobile, hasTouch: use.hasTouch, userAgent: use.userAgent, deviceScaleFactor: use.deviceScaleFactor,
  })
}

/** Signs in as a new guest and returns the guest's name. */
export async function signInAsGuest(page: Page): Promise<string> {
  await page.goto('/entrar')
  await page.getByRole('button', { name: 'Jogar como convidado' }).click()
  const hello = page.getByRole('heading', { name: /^Olá, guest_/ })
  await expect(hello).toBeVisible()
  return (await hello.textContent())!.replace('Olá, ', '').trim()
}

export async function createRoom(
  page: Page,
  opts: {
    seats: number; mode: 'Desligadas' | 'Aleatórias' | 'Draft'; game?: '21' | 'Poker'
    /** Poker only: the starting chips and the hand limit (0 = none); left out, the form's defaults. */
    chips?: 1000 | 2000; hands?: 0 | 30 | 50
  },
): Promise<string> {
  await page.getByRole('button', { name: 'Criar sala' }).click()
  if (opts.game) await page.getByRole('button', { name: opts.game, exact: true }).click()
  await page.getByRole('combobox', { name: 'Cadeiras' }).selectOption(String(opts.seats))
  if (opts.chips) await page.getByRole('combobox', { name: 'Fichas iniciais' }).selectOption(String(opts.chips))
  if (opts.hands !== undefined) await page.getByRole('combobox', { name: 'Limite de mãos' }).selectOption(String(opts.hands))
  await page.getByRole('button', { name: opts.mode, exact: true }).click()
  await page.getByRole('button', { name: 'Criar sala' }).last().click()
  await expect(page).toHaveURL(/\/r\/[A-Za-z0-9_-]{43}$/)
  return new URL(page.url()).pathname
}

/** RF-5: on the phone the page never scrolls sideways. */
export async function expectNoSideScroll(page: Page): Promise<void> {
  const width = page.viewportSize()!.width
  const report = await page.evaluate((w) => {
    if (document.documentElement.scrollWidth <= w) return null
    const out: string[] = []
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect()
      if (r.right > w + 0.5 && r.width > 0) out.push(`${Math.round(r.left)}-${Math.round(r.right)} ${getComputedStyle(el).position} ${el.tagName}.${String(el.className).slice(0, 70)} "${(el.textContent ?? '').trim().slice(0, 25)}"`)
    }
    return `${document.documentElement.scrollWidth}\n${out.slice(0, 30).join('\n')}`
  }, width)
  if (report) console.log('SIDE SCROLL', report)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
}

const clickable = async (page: Page, name: string | RegExp) => {
  const button = page.getByRole('button', { name, exact: typeof name === 'string' }).first()
  return (await button.isVisible().catch(() => false)) && (await button.isEnabled().catch(() => false)) ? button : null
}

export interface PlayLog {
  bets: number
  stands: number
  sideScrollChecks: number
}

/** Plays the seat it is given (bet, stand, take insurance, discard an older card) until the podium, on
 * today's 21 table (the DOM one): with a GPU the phone plays the engine table instead, which Task 9 drives. */
export async function playUntilPodium(page: Page, log: PlayLog = { bets: 0, stands: 0, sideScrollChecks: 0 }): Promise<PlayLog> {
  const podium = page.getByRole('heading', { name: 'Pódio' })
  const phone = page.viewportSize()!.width <= 400
  while (!(await podium.isVisible().catch(() => false))) {
    const bet = await clickable(page, /^Apostar \d+$/)
    const discard = await clickable(page, 'Descartar')
    const insurance = await clickable(page, 'Usar seguro de estouro')
    const stand = await clickable(page, 'Parar')
    if (phone && (bet || stand || discard)) {
      await expectNoSideScroll(page)
      log.sideScrollChecks++
    }
    if (bet) {
      await bet.click().catch(() => {})
      log.bets++
    } else if (discard) await discard.click().catch(() => {})
    else if (insurance) await insurance.click().catch(() => {})
    else if (stand) {
      await stand.click().catch(() => {})
      log.stands++
    }
    await page.waitForTimeout(200)
  }
  // A winner's victory screen opens once the last round has staged; close it like a player would.
  await page.locator('[data-reward="reveal"]').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {})
  await page.getByRole('dialog', { name: 'Vitória' }).getByRole('button', { name: 'Continuar' })
    .click({ timeout: 8_000 }).catch(() => {})
  return log
}

/** Names on the lobby podium marked as winners. */
export async function winners(page: Page): Promise<string[]> {
  return page.getByRole('listitem').filter({ hasText: 'Vencedor' }).getByTestId('podium-name').allTextContents()
}

/**
 * Plays a poker seat until the podium: shoves (or calls a shove, or checks) so the match ends within
 * a few hands. It never plays a chaos card.
 */
export async function playPokerUntilPodium(page: Page): Promise<{ actions: number; sideScrollChecks: number }> {
  const podium = page.getByRole('heading', { name: 'Pódio' })
  const phone = page.viewportSize()!.width <= 400
  const log = { actions: 0, sideScrollChecks: 0 }
  while (!(await podium.isVisible().catch(() => false))) {
    const shove = await clickable(page, /^All-in [\d.]+$/)
    const preset = await clickable(page, 'All-in')
    // On a phone the sizing opens with a tap on Aumentar (DESIGN.md "Mesa de poker").
    const open = await clickable(page, 'Aumentar')
    const call = await clickable(page, /^Pagar [\d.]+$/)
    const check = await clickable(page, 'Passar')
    if (phone && (shove || preset || open || call || check)) {
      await expectNoSideScroll(page)
      log.sideScrollChecks++
    }
    const next = shove ?? preset ?? open ?? call ?? check
    if (next) {
      await next.click().catch(() => {})
      log.actions++
    }
    await page.waitForTimeout(200)
  }
  // The last hand's staging plays on the table until "Pular" goes away.
  await page.getByRole('button', { name: 'Pular' }).waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {})
  await page.getByRole('dialog', { name: 'Vitória' }).getByRole('button', { name: 'Continuar' })
    .click({ timeout: 8_000 }).catch(() => {})
  return log
}

/** A poker match routed through the page's WebSocket (see routeMatch). */
export interface RoutedMatch {
  /** The room's link to open. */
  path: string
  sent: { kind: string; index?: number; card?: string; target?: number }[]
  scenario: { seat: number; steps: string[]; views: PokerFixtureView[] }
  /** The index of the last view sent. */
  at: () => number
}
export interface PokerFixtureView {
  to_act: number | null
  board: string[]
  seats: { seat: number; wild: string | null; choosing?: boolean }[]
  you: { seat: number; spied: { seat: number; card: string; index: number } | null; needs: { card?: string[]; target?: number[] }[] } | null
}

/** A poker match the browser plays against the engine's own recorded views (fixtures/views.json, written by
 * backend/scripts/poker_view_fixtures.py), not against the server: the room's WebSocket is routed. The page
 * gets the room and the scenario's view `from`; each intent it sends is recorded, and the views that follow
 * are sent up to the next one that asks me (the bots' actions come with them). Signed in first (the room
 * page asks the real API who I am). Returns the intents sent and the scenario. */
export async function routeMatch(page: Page, name: string, opts: {
  from?: number
  /** Views that do not ask me follow on their own after this many ms (the bots play). */
  auto?: number
  /** Replaces the scenario's views before they are sent (a test-made ending, say). */
  views?: (views: PokerFixtureView[]) => PokerFixtureView[]
  /** After the last view: the match is over with this result (the room's end screens). */
  end?: { winners: number[]; scores: Record<string, number> }
} = {}): Promise<RoutedMatch> {
  const all = JSON.parse(readFileSync(fileURLToPath(new URL('../src/games/poker/fixtures/views.json', import.meta.url)), 'utf8')) as Record<string, RoutedMatch['scenario']>
  const recorded = all[name]!
  const scenario = { ...recorded, views: opts.views ? opts.views(recorded.views) : recorded.views }
  const me = await page.evaluate(async () => (await (await fetch('/api/me')).json()) as { id: string; username: string })
  const n = (scenario.views[0] as unknown as { seats: unknown[] }).seats.length
  const styles = ['rock', 'maniac', 'fisher']
  const seats = Array.from({ length: n }, (_, seat) => seat === scenario.seat
    ? { kind: 'user', name: me.username, user_id: me.id, connected: true, bot_controlled: false, bot_style: null }
    : { kind: 'bot', name: 'Bot', user_id: null, connected: true, bot_controlled: false, bot_style: styles[seat % 3] })
  const config = { game: 'poker', seats: n, events_mode: 'random', chosen_events: [], fill_with_bots: true, blind_speed: 'normal', hand_limit: 30, starting_chips: 1000 }
  const room = {
    id: 'room-routed', game: 'poker', config, host_id: me.id, closed: false,
    lobby: Array.from({ length: n }, (_, seat) => (seat === scenario.seat ? { user_id: me.id, name: me.username, connected: true } : null)),
    members: [{ user_id: me.id, name: me.username }],
    match: { id: 'match-routed', commit: 'ab', version: 1, finished: false, seats },
  }
  const sent: RoutedMatch['sent'] = []
  let i = opts.from ?? 0
  const asksMe = (v: PokerFixtureView) => v.to_act === scenario.seat || v.seats[scenario.seat]?.choosing === true
  await page.routeWebSocket(/\/ws$/, (ws) => {
    const last = scenario.views.length - 1
    let timer: ReturnType<typeof setTimeout> | null = null
    const ended = () => {
      if (!opts.end) return
      const result = { ...opts.end, seats: seats.map((s) => s.name), data: {} }
      ws.send(JSON.stringify({ type: 'match_over', match_id: 'match-routed', result, seed: '00', commit: 'ab' }))
      ws.send(JSON.stringify({ type: 'room_state', room: { ...room, match: { ...room.match, finished: true } } }))
    }
    const view = () => {
      ws.send(JSON.stringify({
        type: 'match_view', match_id: 'match-routed', version: i + 1, seat: scenario.seat, view: scenario.views[i],
        deadlines: { [scenario.seat]: 30 }, clock_started_at: null, // seconds left, as the server sends them
      }))
      if (timer) clearTimeout(timer)
      if (i === last) ended()
      else if (opts.auto && !asksMe(scenario.views[i]!)) timer = setTimeout(() => { i++; view() }, opts.auto)
    }
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw)) as { type: string; action?: RoutedMatch['sent'][number] }
      if (msg.type === 'join_room') { ws.send(JSON.stringify({ type: 'room_state', room })); view() }
      else if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }))
      else if (msg.type === 'intent' && msg.action) {
        sent.push(msg.action)
        // my action, then the bots' up to my next decision
        while (i < scenario.views.length - 1) { i++; view(); if (asksMe(scenario.views[i]!)) break }
      }
    })
  })
  return { path: `/r/${'a'.repeat(43)}`, sent, scenario, at: () => i }
}
