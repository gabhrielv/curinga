import { expect, type Page } from '@playwright/test'
import { test } from './fixtures'

/** Keeps what the game's worker hears from the engine it opens: no browser tells us of a worker's worker. */
async function listen(page: Page): Promise<() => Promise<string[]>> {
  const [game] = page.workers()
  await game!.evaluate(() => {
    const scope = self as unknown as { heard: string[]; Worker: typeof Worker }
    scope.heard = []
    scope.Worker = class extends scope.Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        this.addEventListener('message', (event: MessageEvent<string>) => scope.heard.push(event.data))
      }
    }
  })
  return () => game!.evaluate(() => (self as unknown as { heard: string[] }).heard)
}

/** The first of my pieces that has somewhere to go, goes there. */
async function move(page: Page): Promise<void> {
  const pieces = page.locator('.chess-flat [role="gridcell"]')
  const dest = page.locator('.chess-flat [role="gridcell"][aria-label*="lance possível"]')
  for (let i = 0; i < 64; i += 1) {
    if (!/peão/.test((await pieces.nth(i).getAttribute('aria-label')) ?? '')) continue
    await pieces.nth(i).click()
    if (await dest.count()) return dest.first().click()
  }
  throw new Error('no pawn can move')
}

test('normal chess is played by Stockfish, that comes with the first match of chess', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByRole('link', { name: 'Nova run' })).toBeVisible({ timeout: 60_000 })
  const heard = await listen(page)

  await page.getByRole('button', { name: 'Escolher o jogo' }).click()
  await page.getByRole('button', { name: 'Xadrez' }).click()
  await page.getByLabel('Nível da IA').selectOption('strong')
  await page.getByRole('button', { name: 'Desligadas' }).click()
  expect(await heard()).toEqual([]) // nobody else pays for it
  await page.getByRole('button', { name: 'Jogar', exact: true }).click()
  // on until we are out of its opening book, and past the slips it makes on purpose
  await expect(async () => {
    await expect(page.locator('.chess-me')).toContainText('Sua vez', { timeout: 10_000 })
    await move(page)
    await expect.poll(async () => (await heard()).some((line) => line.startsWith('bestmove')), { timeout: 5_000 }).toBe(true)
  }).toPass({ timeout: 120_000 })
  await expect(page.locator('.chess-me')).toContainText('Sua vez') // and its move is on the board
})
