import { expect, test, type Page } from '@playwright/test'
import { GONE, newPlayer } from './fixtures'
import { accountSeal, goTo, GPU, ledger, openRunAt, openStops, paper, play21, playFight, restartApi } from './run-fixtures'

// A run is kept by the server at every decision: the browser may close and the server restart (spec F4 §13.2).

/** Where the 21 stands: the round, and what each side has on the table. */
const standing = async (page: Page) => (await page.getByText(/^Rodada \d+\/10$/).textContent()) + (await page.getByText(/ fichas$/).allTextContents()).join()

async function intoTheThirdRound(page: Page): Promise<string> {
  await goTo(page, openStops(page, /21/).first())
  const third = page.getByText('Rodada 3/10', { exact: true })
  while (!(await third.isVisible().catch(() => false))) {
    await play21(page)
    await page.waitForTimeout(150)
  }
  await expect(page.getByRole('button', { name: /^Apostar \d+$/ })).toBeVisible()
  return standing(page)
}

test.setTimeout(180_000)

test.beforeEach(({ page }) => {
  test.skip(GPU && page.viewportSize()!.width < 700, 'the phone with a GPU plays the engine table')
})

test('a fight left by closing the browser is on the same round when I come back', async ({ page }) => {
  await openRunAt(page, 'blackjack')
  const left = await intoTheThirdRound(page)
  const context = page.context()
  await page.close()
  const back = await context.newPage()
  await back.goto('/')
  await expect(back.getByRole('region', { name: 'Run solo' })).toContainText('Ato 1, andar 1.')
  await back.getByRole('link', { name: 'Continuar a run' }).click()
  await expect(back.getByRole('button', { name: /^Apostar \d+$/ })).toBeVisible()
  expect(await standing(back)).toBe(left)
  await playFight(back, play21)
  await expect(paper(back, /^(Você venceu|Você perdeu|Empate)$/)).toBeVisible()
})

test('a guest who creates an account goes on with the run on another device', async ({ page, browser }, testInfo) => {
  await openRunAt(page, 'rest')
  await paper(page).getByRole('button', { name: /^Dormir/ }).click()
  await paper(page).getByRole('button', { name: 'Seguir' }).click()
  const owed = page.locator('.desk-debt')
  await expect(owed).toHaveText(/^[\d.]{5,6}$/) // the old sum is struck out before the new one stands alone
  const debt = (await owed.textContent())!
  const username = `run_${Date.now().toString(36)}${testInfo.project.name[0]}`, password = `senha-${username}`
  await page.goto('/config')
  await page.getByLabel('Usuário').fill(username)
  await page.getByLabel('Senha').fill(password)
  await page.getByRole('button', { name: 'Salvar conta' }).click()
  await expect(page.getByRole('button', { name: 'Salvar conta' })).toHaveCount(0)

  const other = await newPlayer(browser, testInfo), there = await other.newPage()
  await there.goto('/entrar')
  await there.getByLabel('Usuário').fill(username)
  await there.getByLabel('Senha').fill(password)
  await there.getByRole('button', { name: 'Entrar', exact: true }).click()
  await there.getByRole('link', { name: 'Continuar a run' }).click()
  await expect(there.locator('.desk-debt')).toHaveText(debt)
  await expect(ledger(there).getByRole('button', { name: /você está aqui/ })).toBeVisible()
  await other.close()
})

test('the server restarts in the middle of a fight, and it goes on', async ({ page }, testInfo) => {
  test.skip(process.env.E2E_RESTART !== '1', 'set E2E_RESTART=1 to restart the compose api service')
  test.skip(testInfo.project.name !== 'phone', 'one restart is enough')
  await openRunAt(page, 'blackjack')
  const left = await intoTheThirdRound(page)
  restartApi()
  // nobody plays for me meanwhile: the same round, the same chips
  await expect.poll(async () => {
    const bet = page.getByRole('button', { name: /^Apostar \d+$/ })
    return (await page.getByText(/Reconectando/).count()) === 0 && (await bet.isEnabled(GONE).catch(() => false))
  }, { timeout: 90_000 }).toBe(true)
  await expect(accountSeal(page)).toBeVisible()
  expect(await standing(page)).toBe(left)
  await playFight(page, play21)
  await expect(paper(page, /^(Você venceu|Você perdeu|Empate)$/)).toBeVisible()
})
