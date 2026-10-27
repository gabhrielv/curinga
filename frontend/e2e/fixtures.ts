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

/** Plays the seat it is given (bet, stand, take insurance, discard an older card) until the podium. */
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
 * Plays a poker seat until the podium: discards when a draft card asks for it, otherwise shoves
 * (or calls a shove, or checks) so the match ends within a few hands.
 */
export async function playPokerUntilPodium(page: Page): Promise<{ actions: number; sideScrollChecks: number }> {
  const podium = page.getByRole('heading', { name: 'Pódio' })
  const phone = page.viewportSize()!.width <= 400
  const log = { actions: 0, sideScrollChecks: 0 }
  while (!(await podium.isVisible().catch(() => false))) {
    const discard = await clickable(page, 'Descartar')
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
    const next = discard ?? shove ?? preset ?? open ?? call ?? check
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
