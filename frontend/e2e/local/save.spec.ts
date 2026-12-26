import { expect, type Page } from '@playwright/test'
import { goTo, openStops, paper, play21, playFight } from '../run-fixtures'
import { openRunAt, test } from './fixtures'

// The game is kept in the browser at every decision (spec 2026-12-25 §4): what the page showed is saved.

const bet = (page: Page) => page.getByRole('button', { name: /^Apostar \d+$/ })
/** Where the 21 stands: the round, and what each side has on the table. */
const standing = async (page: Page) => (await page.getByText(/^Rodada \d+\/10$/).textContent()) + (await page.getByText(/ fichas$/).allTextContents()).join()

async function intoRound(page: Page, round: number): Promise<void> {
  const there = page.getByText(`Rodada ${round}/10`, { exact: true })
  while (!(await there.isVisible().catch(() => false))) {
    await play21(page)
    await page.waitForTimeout(100)
  }
  await expect(bet(page)).toBeVisible()
}

test('a run begins with no server, and its first choice is there after a reload', async ({ page }) => {
  await page.goto('./run')
  await page.getByRole('button', { name: 'Abrir a conta' }).click({ timeout: 60_000 })
  await paper(page).getByRole('button', { name: /Crédito maior/ }).click()
  await expect(page.getByText('55.000')).toBeVisible()
  await page.reload()
  await expect(page.getByText('55.000')).toBeVisible({ timeout: 60_000 })
})

test('a fight is on the same cards after a reload, and is played to its end', async ({ page }) => {
  await openRunAt(page, 'blackjack')
  await goTo(page, openStops(page, /21/).first())
  await intoRound(page, 3)
  const left = await standing(page)
  await page.reload()
  await expect(bet(page)).toBeVisible({ timeout: 60_000 })
  expect(await standing(page)).toBe(left)
  await playFight(page, play21)
  await expect(paper(page, /^(Você venceu|Você perdeu|Empate)$/)).toBeVisible()
})

test('a page killed in the middle of a move opens before it or after it, and goes on', async ({ page }) => {
  await openRunAt(page, 'blackjack')
  await goTo(page, openStops(page, /21/).first())
  let here = page
  for (const wait of [0, 5, 20, 60]) {
    await expect(bet(here)).toBeEnabled({ timeout: 60_000 })
    await bet(here).click()
    await here.waitForTimeout(wait)
    await here.close()
    here = await page.context().newPage()
    await here.goto('./run')
    await expect(here.getByText(/^Rodada \d+\/10$/)).toBeVisible({ timeout: 60_000 })
    // whatever was there is played on, to the next bet or out of the fight
    await expect.poll(async () => (await bet(here).isVisible()) || !(await play21(here)), { intervals: [150] }).toBe(true)
  }
  await playFight(here, play21)
  await expect(paper(here, /^(Você venceu|Você perdeu|Empate)$/)).toBeVisible()
})
