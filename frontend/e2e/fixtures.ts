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

export async function createRoom(page: Page, opts: { seats: number; mode: 'Desligadas' | 'Aleatórias' | 'Draft' }): Promise<string> {
  await page.getByRole('button', { name: 'Criar sala' }).click()
  await page.getByRole('combobox', { name: 'Cadeiras' }).selectOption(String(opts.seats))
  await page.getByRole('button', { name: opts.mode, exact: true }).click()
  await page.getByRole('button', { name: 'Criar sala' }).last().click()
  await expect(page).toHaveURL(/\/r\/[A-Za-z0-9_-]{43}$/)
  return new URL(page.url()).pathname
}

/** RF-5: on the phone the page never scrolls sideways. */
export async function expectNoSideScroll(page: Page): Promise<void> {
  const width = page.viewportSize()!.width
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
