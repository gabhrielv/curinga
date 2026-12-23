import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test'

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
    /** "Escolhidas a dedo" checks every event the game has, or only the `cards` named. */
    seats: number; mode: 'Desligadas' | 'Aleatórias' | 'Draft' | 'Escolhidas a dedo'; game?: '21' | 'Poker'
    cards?: string[]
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
  if (opts.mode === 'Escolhidas a dedo' && opts.cards) for (const name of opts.cards) await page.getByRole('checkbox', { name, exact: true }).check()
  else if (opts.mode === 'Escolhidas a dedo') for (const box of await page.locator('fieldset li input[type="checkbox"]').all()) await box.check()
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

/** How long a readiness check, or the click after it, waits for a button that went away between the two
 * (a table that closed for the podium): without it, isEnabled and click wait for the button with no end. */
export const GONE = { timeout: 1_000 }

const clickable = async (page: Page, name: string | RegExp) => {
  const button = page.getByRole('button', { name, exact: typeof name === 'string' }).first()
  return (await button.isVisible().catch(() => false)) && (await button.isEnabled(GONE).catch(() => false)) ? button : null
}

export interface PlayLog {
  bets: number
  stands: number
  /** Chaos cards of mine played on my turn. */
  plays: number
  sideScrollChecks: number
}

/** What plays a chaos card of the 21, or answers what it asks: its number, or which of my hands. */
const PLAY = /^(Jogar|Limite \d+|Pede até \d+|Para no \d+|Mão \d · .*)$/

/** Plays the seat it is given (bet, play each chaos card once it may, stand, take the Seguro, discard an
 * older card) until the podium, on the 21's DOM table: with a GPU the phone plays the engine table instead. */
export async function playUntilPodium(page: Page, log: PlayLog = { bets: 0, stands: 0, plays: 0, sideScrollChecks: 0 }): Promise<PlayLog> {
  const podium = page.getByRole('heading', { name: 'Pódio' })
  const phone = page.viewportSize()!.width <= 400
  while (!(await podium.isVisible().catch(() => false))) {
    const bet = await clickable(page, /^Apostar \d+$/)
    const discard = await clickable(page, 'Descartar')
    const insurance = await clickable(page, 'Usar seguro de estouro')
    const stand = await clickable(page, 'Parar')
    const card = page.getByRole('listitem').getByRole('button', { name: PLAY }).first()
    const play = (await card.isVisible().catch(() => false)) && (await card.isEnabled(GONE).catch(() => false)) ? card : null
    if (phone && (bet || stand || discard)) {
      await expectNoSideScroll(page)
      log.sideScrollChecks++
    }
    if (bet) {
      await bet.click(GONE).catch(() => {})
      log.bets++
    } else if (discard) await discard.click(GONE).catch(() => {})
    else if (insurance) await insurance.click(GONE).catch(() => {})
    else if (play) await play.click(GONE).then(() => { log.plays++ }, () => {})
    else if (stand) {
      await stand.click(GONE).catch(() => {})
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

export type Point = { x: number; y: number }

/** A drag on the page, the mouse on the desktop and a finger (touch events) on the phone, toward `to`
 * in small steps; `until` stops it early, once it holds (the size under my finger, say). */
export async function drag(page: Page, phone: boolean, from: Point, to: Point, until?: () => Promise<boolean>): Promise<void> {
  const steps = 24
  const at = (i: number): Point => ({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps })
  const cdp = phone ? await page.context().newCDPSession(page) : null
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: Point) =>
    cdp!.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] })
  if (cdp) await touch('touchStart', from)
  else { await page.mouse.move(from.x, from.y); await page.mouse.down() }
  for (let i = 1; i <= steps; i++) {
    if (cdp) await touch('touchMove', at(i))
    else await page.mouse.move(at(i).x, at(i).y)
    if (until && await until()) break
  }
  if (cdp) { await touch('touchEnd'); await cdp.detach() }
  else await page.mouse.up()
}

/** Two quick taps (a click each on the desktop, two touches on the phone). */
export async function doubleTap(page: Page, phone: boolean, at: Point): Promise<void> {
  if (!phone) { await page.mouse.click(at.x, at.y); await page.mouse.click(at.x, at.y); return }
  const cdp = await page.context().newCDPSession(page)
  for (let i = 0; i < 2; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await cdp.detach()
}

export const centre = (b: { x: number; y: number; width: number; height: number }): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

/** The kinds of the intents this page sends to the server, in order. Call it before the room's socket opens. */
export function recordIntents(page: Page): string[] {
  const intents: string[] = []
  page.on('websocket', (socket) => socket.on('framesent', ({ payload }) => {
    try {
      const frame = JSON.parse(typeof payload === 'string' ? payload : payload.toString()) as { type?: string; action?: { kind: string } }
      if (frame.type === 'intent' && frame.action) intents.push(frame.action.kind)
    } catch { /* not JSON */ }
  }))
  return intents
}

/** Whether the page's top element at this point is the table's canvas (no HUD over it). */
const canvasAt = (page: Page, p: Point) =>
  page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.matches('.bj-table canvas') ?? false, p)

/** A point of the felt with nothing of the HUD over it, for the signals. */
async function freeFelt(page: Page): Promise<Point | null> {
  const { width, height } = page.viewportSize()!
  for (const [u, v] of [[0.5, 0.42], [0.5, 0.5], [0.42, 0.36], [0.58, 0.56]] as const) {
    const p = { x: Math.round(width * u), y: Math.round(height * v) }
    if (await canvasAt(page, p)) return p
  }
  return null
}

export interface EngineTableLog {
  bets: number
  /** The 600 bet made once, after Limpar emptied the circle. */
  bigBet: boolean
  /** Pedir by two taps on the felt, Parar by a swipe over my hand, the Seguro used. */
  tapHits: number
  swipeStands: number
  /** Chaos cards of mine played: read on the table, then played (the Seguro, from the bar). */
  plays: number
  sideScrollChecks: number
}

/** Plays my seat on the 21's engine table (the phone with a GPU) until the podium. The canvas has no DOM
 * to click: the bar's plates and the key targets are the way in. It bets with the tray's chips (600 once,
 * after Limpar takes a first chip back, then 25), hits with two taps on the felt and stands with a swipe
 * over my hand (each until it has worked once, the plates after: Pedir under 12, else Parar), plays the
 * first of my chaos cards that it may each round, and takes the Seguro whenever the table offers it. `intents` is the page's record (recordIntents), `me` my name
 * on the podium. */
export async function playUntilPodiumOnTheEngineTable(page: Page, intents: string[], me: string): Promise<EngineTableLog> {
  const log: EngineTableLog = { bets: 0, bigBet: false, tapHits: 0, swipeStands: 0, plays: 0, sideScrollChecks: 0 }
  const podium = page.getByRole('heading', { name: 'Pódio' })
  const bar = page.getByRole('group', { name: 'Suas ações' })
  const plate = (name: string | RegExp) => bar.getByRole('button', { name, exact: typeof name === 'string' })
  const ready = async (name: string | RegExp) => {
    const b = plate(name).first()
    return (await b.isVisible().catch(() => false)) && (await b.isEnabled(GONE).catch(() => false)) ? b : null
  }
  const chip = (den: number) => page.getByTestId(`key-target-tray-${den}`)
  /** Whether the server got `kind` after the `n`th intent within a few seconds. */
  const sent = (kind: string, n: number) => expect.poll(() => intents.slice(n), { timeout: 4_000 }).toContain(kind).then(() => true, () => false)
  /** Opens my chaos cards and plays the first one that I may: whether the server got it. */
  const playCard = async (n: number): Promise<boolean> => {
    const cards = page.locator('[data-testid^="key-target-chaos-"]:not([data-testid="key-target-chaos-hand"])')
    await page.getByTestId('key-target-chaos-hand').click(GONE)
    await expect(cards.first()).toBeVisible()
    for (let k = 0, held = await cards.count(); k < held; k++) {
      await page.getByTestId(`key-target-chaos-${k}`).click(GONE)
      const panel = page.getByRole('dialog'), play = panel.getByRole('button', { name: PLAY }).first()
      await expect(panel).toBeVisible()
      if (await play.isVisible()) {
        await play.click(GONE)
        // with my hand split it may ask which: the first
        const which = page.getByRole('dialog', { name: 'Para qual mão?' })
        if (await which.isVisible()) await which.getByRole('button', { name: PLAY }).first().click(GONE)
        return sent('play_card', n)
      }
      await panel.getByRole('button', { name: /^(Guardar|Voltar)$/ }).click(GONE)
      await expect(cards.first()).toBeVisible()
    }
    await page.keyboard.press('Escape')
    return false
  }
  let tried = -1 // the bets made when I last looked at my cards
  const total = async () => Number((await page.locator('.bj-pot').textContent().catch(() => ''))?.match(/Você tem (\d+)/)?.[1] ?? 0)
  while (!(await podium.isVisible().catch(() => false))) {
    const bet = await ready(/^Apostar/) ?? (await plate(/^Apostar/).isVisible().catch(() => false) ? plate(/^Apostar/) : null)
    const use = await ready('Usar seguro')
    const hit = await ready('Pedir')
    if (bet || hit) {
      await expectNoSideScroll(page)
      log.sideScrollChecks++
    }
    const n = intents.length
    if (bet && await chip(25).isVisible().catch(() => false)) {
      if (!log.bigBet) {
        // a chip in, Limpar takes it back, then 500 + 100
        await chip(25).click()
        await plate('Limpar').click()
        await expect(plate(/^Apostar$/)).toBeDisabled()
        await chip(500).click()
        await chip(100).click()
        await plate('Apostar 600').click()
        log.bigBet = await sent('bet', n)
      } else {
        await chip(25).click()
        await plate('Apostar 25').click(GONE).catch(() => {})
      }
      if (await sent('bet', n)) log.bets++
    } else if (use) {
      await use.click(GONE).catch(() => {})
      if (await sent('play_card', n)) log.plays++
    } else if (hit) {
      if (log.bets !== tried && await page.getByTestId('key-target-chaos-hand').isVisible().catch(() => false)) {
        // once a round (a clock that runs out meanwhile closes what I was reading)
        tried = log.bets
        if (await playCard(n).catch(() => false)) log.plays++
        await page.waitForTimeout(200)
        continue
      }
      const hands = await page.locator('[data-testid^="key-target-hand-"]').count()
      const felt = await freeFelt(page)
      if (!log.tapHits && felt) {
        await doubleTap(page, true, felt)
        if (await sent('hit', n)) log.tapHits++
      } else if (!log.swipeStands && hands === 1) {
        const box = (await page.getByTestId('key-target-hand-0').boundingBox())!
        const from = centre(box), width = page.viewportSize()!.width
        if (await canvasAt(page, from)) {
          await drag(page, true, from, { x: from.x + (from.x > width / 2 ? -90 : 90), y: from.y + 4 })
          if (await sent('stand', n)) log.swipeStands++
        } else await plate('Parar').click(GONE).catch(() => {})
      } else if (await total() < 12) await hit.click(GONE).catch(() => {})
      else await plate('Parar').click(GONE).catch(() => {})
    }
    await page.waitForTimeout(200)
  }
  // A winner's victory screen opens once the last round has staged on the table (the room holds it while
  // the scene is busy, which can outlast the podium by more than a few seconds): wait for it and close it
  // like a player would. No one else gets it.
  if ((await winners(page)).includes(me)) {
    const victory = page.getByRole('dialog', { name: 'Vitória' })
    await victory.getByRole('button', { name: 'Continuar' }).click({ timeout: 60_000 })
    await expect(victory).toHaveCount(0)
  }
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
      await next.click(GONE).catch(() => {})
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

export interface ChaosPlay { hand: string; card: string; choice: string | null }

const amount = (text: string) => Number(text.replace(/\D/g, ''))
const ready = async (locator: Locator) =>
  (await locator.isVisible().catch(() => false)) && (await locator.isEnabled(GONE).catch(() => false))

/**
 * Plays my poker seat to the podium on the engine table. On my turn I first play every chaos card I may
 * play, at its first chance, taking the first choice offered (an Espiã's first opponent, a Coringa's first
 * board card, the first of my cards for a Troca), then check, call no more than the big blind, or fold to
 * any raise. A Mordaça has no turn of its own: it goes with my call (armed with a tap, the call reads
 * "Pagar X e travar"). A Coringa waits for the board (dim in my hand before the flop, wave 1 spec §11.3);
 * in a hand where it waits I call raises of up to 10 big blinds (the bots raise most hands) so the flop
 * comes and it can go. Each card played must show in the cartouche as mine.
 */
export async function playChaosUntilPodium(page: Page): Promise<ChaosPlay[]> {
  const podium = page.getByRole('heading', { name: 'Pódio' })
  const plates = page.getByRole('group', { name: 'Suas ações' })
  const cartouche = page.getByRole('status', { name: 'Caos' })
  const mine = (card: string) => expect(cartouche).toHaveText(new RegExp(`${card} \\([^)]*você`))
  const choice = page.getByRole('dialog', { name: /^(Quem você quer espiar\?|Qual carta da mesa vira o seu curinga\?|Escolha a carta que sai)$/ })
  // my chaos cards: the plates' buttons on the desktop; on the phone they stand on the felt, and a tap there opens them
  const phone = page.viewportSize()!.width <= 500
  // (a Coringa before the flop is in my hand too, but a tap on it only says it waits for the board; the
  // Mordaça is a toggle, armed for my call below)
  const playable = phone
    ? page.locator('[data-testid^="key-target-chaos-"]:not([data-says]):not([title="Mordaça"])').first()
    : page.getByRole('group', { name: 'Suas cartas de caos' }).locator('button:not([disabled]):not([aria-disabled="true"]):not([aria-pressed])').first()
  const waiting = phone
    ? page.locator('[data-testid^="key-target-chaos-"][data-says]:not([title="Mordaça"])').first()
    : page.getByRole('group', { name: 'Suas cartas de caos' }).locator('button[aria-disabled="true"]:not([aria-pressed])').first()
  const gag = phone
    ? page.locator('[data-testid^="key-target-chaos-"][title="Mordaça"]:not([data-says])').first()
    : page.getByRole('group', { name: 'Suas cartas de caos' }).getByRole('button', { name: 'Mordaça', pressed: false }).first()
  const fold = plates.getByRole('button', { name: 'Desistir', exact: true })
  const check = plates.getByRole('button', { name: 'Passar', exact: true })
  const call = plates.getByRole('button', { name: /^Pagar [\d.]+( e travar)?$/ })
  const hand = async () => (await page.getByText(/^Mão \d+ de 30$/).textContent())!
  // RF-5: an open choice must fit a 360 px phone too.
  const noSideScroll = async () => { if (page.viewportSize()!.width <= 400) await expectNoSideScroll(page) }
  const plays: ChaosPlay[] = []
  let wildWaits: string | null = null // the hand in which my Coringa waits for the flop

  while (!(await podium.isVisible().catch(() => false))) {
    await expect(page.getByRole('alert')).toHaveCount(0)
    if (!(await ready(fold))) {
      await page.waitForTimeout(200)
      continue
    }
    const now = await hand()
    if (await waiting.isVisible().catch(() => false)) wildWaits = now
    if (await ready(playable)) {
      const card = phone ? (await playable.getAttribute('title'))! : (await playable.textContent())!.trim()
      await playable.click()
      await page.getByRole('dialog', { name: card }).getByRole('button', { name: 'Jogar a carta' }).click()
      let picked: string | null = null
      if (await choice.isVisible({ timeout: 1_000 }).catch(() => false)) {
        await noSideScroll()
        const first = choice.getByRole('button', { name: /^Espiar |vira o seu curinga$| sai$/ }).first()
        picked = await first.getAttribute('aria-label')
        await first.click()
      }
      await mine(card)
      plays.push({ hand: now, card, choice: picked })
      continue
    }
    const big = amount((await page.getByText(/· Blinds [\d.]+\/[\d.]+$/).textContent())!.split('/')[1]!)
    const limit = wildWaits === now ? 10 * big : big
    const owe = (await ready(call)) ? amount((await call.getAttribute('aria-label')) ?? (await call.textContent())!) : null
    if (await ready(check)) await check.click(GONE).catch(() => {})
    else if (owe !== null && owe <= limit) {
      // my Mordaça goes with my call: armed, the call says so, and the table's bet becomes the cap
      if (await ready(gag)) {
        await gag.click()
        await expect(plates.getByRole('button', { name: /^Pagar [\d.]+ e travar$/ })).toBeVisible()
        await call.click(GONE).catch(() => {})
        await mine('Mordaça')
        plays.push({ hand: now, card: 'Mordaça', choice: null })
      } else await call.click(GONE).catch(() => {})
    } else await fold.click(GONE).catch(() => {})
    await page.waitForTimeout(200)
  }
  await page.getByRole('button', { name: 'Pular' }).waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {})
  await page.getByRole('dialog', { name: 'Vitória' }).getByRole('button', { name: 'Continuar' })
    .click({ timeout: 8_000 }).catch(() => {})
  return plays
}

/** A match routed through the page's WebSocket (see routeMatch and routeBlackjackMatch). */
export interface RoutedMatch<V = PokerFixtureView> {
  /** The room's link to open. */
  path: string
  sent: { kind: string; index?: number; card?: string; target?: number; amount?: number; gag?: number }[]
  scenario: { seat: number; steps: string[]; views: V[] }
  /** The index of the last view sent. */
  at: () => number
}
export interface PokerFixtureView {
  to_act: number | null
  board: string[]
  seats: { seat: number; wild: string | null }[]
  you: { seat: number; hole: string[]; spied: { seat: number; card: string; index: number } | null; needs: { card?: string[]; target?: number[]; hole?: string[] }[] } | null
}
/** What the 21's routed tests read of a view (the rest goes to the page as it is). */
export interface BlackjackFixtureView {
  phase: string
  round: number
  seats: { seat: number }[]
  you: { seat: number; legal: string[]; chaos_hand: string[]; playable_cards: number[] } | null
}

interface RouteOptions<V> {
  from?: number
  /** Views that do not ask me follow on their own after this many ms (the bots play). */
  auto?: number
  /** Replaces the scenario's views before they are sent (a test-made ending, say). */
  views?: (views: V[]) => V[]
  /** After the last view: the match is over with this result (the room's end screens). */
  end?: { winners: number[]; scores: Record<string, number> }
}

const fixtureViews = <V>(path: string, name: string): RoutedMatch<V>['scenario'] =>
  (JSON.parse(readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')) as Record<string, RoutedMatch<V>['scenario']>)[name]!

/** Routes the room's WebSocket to a recorded scenario: the page gets the room and the view `from`; each
 * intent it sends is recorded, and the views that follow are sent up to the next one that asks me (the
 * bots' actions come with them). Signed in first (the room page asks the real API who I am). */
async function routeRoom<V>(page: Page, o: {
  game: 'poker' | 'blackjack'
  config: Record<string, unknown>
  recorded: RoutedMatch<V>['scenario']
  asksMe: (scenario: RoutedMatch<V>['scenario'], i: number) => boolean
  opts: RouteOptions<V>
}): Promise<RoutedMatch<V>> {
  const { recorded, opts } = o
  const scenario = { ...recorded, views: opts.views ? opts.views(recorded.views) : recorded.views }
  const me = await page.evaluate(async () => (await (await fetch('/api/me')).json()) as { id: string; username: string })
  const n = (scenario.views[0] as unknown as { seats: unknown[] }).seats.length
  const styles = ['rock', 'maniac', 'fisher']
  const seats = Array.from({ length: n }, (_, seat) => seat === scenario.seat
    ? { kind: 'user', name: me.username, user_id: me.id, connected: true, bot_controlled: false, bot_style: null }
    : { kind: 'bot', name: 'Bot', user_id: null, connected: true, bot_controlled: false, bot_style: styles[seat % 3] })
  const config = { game: o.game, seats: n, ...o.config }
  const room = {
    id: 'room-routed', game: o.game, config, host_id: me.id, closed: false,
    lobby: Array.from({ length: n }, (_, seat) => (seat === scenario.seat ? { user_id: me.id, name: me.username, connected: true } : null)),
    members: [{ user_id: me.id, name: me.username }],
    match: { id: 'match-routed', commit: 'ab', version: 1, finished: false, seats },
  }
  const sent: RoutedMatch<V>['sent'] = []
  let i = opts.from ?? 0
  const asksMe = (k: number) => o.asksMe(scenario, k)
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
      else if (opts.auto && !asksMe(i)) timer = setTimeout(() => { i++; view() }, opts.auto)
    }
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw)) as { type: string; action?: RoutedMatch<V>['sent'][number] }
      if (msg.type === 'join_room') { ws.send(JSON.stringify({ type: 'room_state', room })); view() }
      else if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }))
      else if (msg.type === 'intent' && msg.action) {
        sent.push(msg.action)
        // my action, then the bots' up to my next decision
        while (i < scenario.views.length - 1) { i++; view(); if (asksMe(i)) break }
      }
    })
  })
  return { path: `/r/${'a'.repeat(43)}`, sent, scenario, at: () => i }
}

/** A poker match the browser plays against the engine's own recorded views (fixtures/views.json, written by
 * backend/scripts/poker_view_fixtures.py), not against the server: the room's WebSocket is routed. Returns
 * the intents sent and the scenario. */
export async function routeMatch(page: Page, name: string, opts: RouteOptions<PokerFixtureView> = {}): Promise<RoutedMatch> {
  return routeRoom(page, {
    game: 'poker', opts,
    config: { events_mode: 'random', chosen_events: [], fill_with_bots: true, blind_speed: 'normal', hand_limit: 30, starting_chips: 1000 },
    recorded: fixtureViews<PokerFixtureView>('../src/games/poker/fixtures/views.json', name),
    asksMe: (s, k) => s.views[k]!.to_act === s.seat,
  })
}

/** The same for a 21 match (backend/scripts/blackjack_view_fixtures.py): a view asks me when the scenario's
 * next step is mine (in the 21 everyone bets at once, so `legal` alone does not say whose step comes). */
export async function routeBlackjackMatch(page: Page, name: string, opts: RouteOptions<BlackjackFixtureView> = {}): Promise<RoutedMatch<BlackjackFixtureView>> {
  return routeRoom(page, {
    game: 'blackjack', opts,
    config: { events_mode: 'draft', chosen_events: [], fill_with_bots: true, total_rounds: 10 },
    recorded: fixtureViews<BlackjackFixtureView>('../src/games/blackjack/fixtures/views.json', name),
    asksMe: (s, k) => s.steps[k + 1]?.startsWith(`${s.seat}:`) ?? false,
  })
}
