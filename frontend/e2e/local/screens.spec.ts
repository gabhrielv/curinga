import { expect } from '@playwright/test'
import { giveUpChess, goTo, openStops, paper, playPoker } from '../run-fixtures'
import { openRunAt, putSave, saveAt, test } from './fixtures'

const LOAD = { timeout: 60_000 }
const told = /^(Você venceu|Você perdeu|Empate)$/

test('the first visit: the hub at once, and a match against the AI with no room in between', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Sente-se à mesa' })).toBeVisible({ timeout: 5_000 }) // before Python is ready
  await page.getByRole('button', { name: 'Escolher o jogo' }).click()
  await page.getByRole('button', { name: 'Jogar', exact: true }).click()
  await expect(page.getByText('Rodada 1/10')).toBeVisible(LOAD)
  await expect(page.getByText('Você (Você)')).toHaveCount(0)
  // left for the hub, it waits there for me, stopped
  await page.getByRole('link', { name: 'Curinga' }).click()
  await page.getByRole('button', { name: 'Continuar a partida: 21' }).click()
  await expect(page.getByText('Rodada 1/10')).toBeVisible()
})

test('a fight of chess, given up, comes back to the desk', async ({ page }) => {
  await openRunAt(page, 'chess')
  await goTo(page, openStops(page, /xadrez/).first())
  await giveUpChess(page)
  await page.getByRole('button', { name: 'Ver a conta', exact: true }).click()
  await expect(paper(page, told)).toBeVisible()
})

test.describe('the poker, which only draws in WebGL', () => {
  test.use({ webgl: true })
  test('a hand of poker is played, and the next is dealt', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone', "headless Chrome's software WebGL takes seconds a frame")
    await openRunAt(page, 'poker')
    await goTo(page, openStops(page, /poker/i).first())
    // one hand, not the fight: with no GPU a hand may take a minute to be drawn
    await expect(async () => {
      await playPoker(page)
      const next = page.getByText(/^Mão ([2-9]|\d\d)$/).or(page.getByRole('button', { name: 'Ver a conta', exact: true }))
      await expect(next.first()).toBeVisible({ timeout: 500 })
    }).toPass({ timeout: 200_000, intervals: [100] })
  })
})

test('one tab plays at a time, and the game goes where it is asked', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Nova run' })).toBeVisible(LOAD)
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByRole('heading', { name: 'O jogo está aberto em outra aba' })).toBeVisible()
  await other.getByRole('button', { name: 'Jogar nesta aba' }).click()
  await expect(other.getByRole('link', { name: 'Nova run' })).toBeVisible(LOAD)
  await expect(page.getByRole('heading', { name: 'O jogo está aberto em outra aba' })).toBeVisible()
})

test('a table whose file is gone brings the new page by itself', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'iphone', "Playwright's WebKit goes on answering what it was told once")
  let refused = 0
  // no-store: the new page asks for a new name, which no browser remembers as missing
  const missing = { status: 404, headers: { 'Cache-Control': 'no-store' }, body: '' }
  await page.route('**/assets/RunPage-*.js', (route) => ((refused += 1) === 1 ? route.fulfill(missing) : route.continue()))
  await page.goto('/run')
  await expect(page.getByRole('button', { name: 'Abrir a conta' })).toBeVisible(LOAD)
  expect(refused).toBe(2)
})

test('Python that does not come is told, and asked for again', async ({ page }) => {
  let down = true
  await page.route('**/python_stdlib.zip', (route) => (down ? route.abort() : route.continue()))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'O jogo não carregou' })).toBeVisible(LOAD)
  down = false
  await page.getByRole('button', { name: 'Tentar de novo' }).click()
  await expect(page.getByRole('link', { name: 'Nova run' })).toBeVisible(LOAD)
})

test('a save of a newer game is left as it is', async ({ page }) => {
  const newer = JSON.stringify({ ...JSON.parse(saveAt('shop')), rules_version: 9_999 })
  await putSave(page, newer)
  await page.goto('/run')
  await expect(page.getByRole('heading', { name: 'Há uma versão nova do jogo' })).toBeVisible(LOAD)
  await page.goto('/favicon.svg')
  const kept = await page.evaluate(() => new Promise((resolve) => {
    const request = indexedDB.open('curinga', 1)
    request.onsuccess = () => {
      const get = request.result.transaction('save').objectStore('save').get('game')
      get.onsuccess = () => resolve(get.result)
    }
  }))
  expect(kept).toBe(newer)
})

test('where nothing can be kept, it says so and plays', async ({ page }) => {
  // the worker's IndexedDB says no, as a full disk or a private window does
  await page.route('**/assets/worker-*.js', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: `Object.defineProperty(self, 'indexedDB', { value: undefined });${await response.text()}` })
  })
  await page.goto('/run')
  await page.getByRole('button', { name: 'Abrir a conta' }).click(LOAD)
  await expect(page.getByText(/Este navegador não está salvando o jogo/)).toBeVisible()
  await expect(paper(page, 'Para começar')).toBeVisible()
})
