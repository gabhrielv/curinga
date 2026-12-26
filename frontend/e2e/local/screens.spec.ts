import { expect } from '@playwright/test'
import { giveUpChess, goTo, openStops, paper, playFight, playPoker } from '../run-fixtures'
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
  test('a fight of poker is played to its end', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone', "headless Chrome's software WebGL takes seconds a frame")
    await openRunAt(page, 'poker')
    await goTo(page, openStops(page, /poker/i).first())
    await playFight(page, playPoker)
    await expect(paper(page, told)).toBeVisible()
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

test('a table whose file is gone brings the new page by itself', async ({ page }) => {
  let refused = 0
  await page.route('**/assets/RunPage-*.js', (route) => ((refused += 1) === 1 ? route.fulfill({ status: 404, body: '' }) : route.continue()))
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
  await page.addInitScript(() => {
    const NativeWorker = window.Worker
    // the worker's IndexedDB says no, as a full disk or a private window does
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (!String(url).includes('worker-')) { super(url, options); return }
        const code = `Object.defineProperty(self, 'indexedDB', { value: undefined }); await import(${JSON.stringify(String(new URL(url, location.href)))})`
        super(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), options)
      }
    }
  })
  await page.goto('/run')
  await page.getByRole('button', { name: 'Abrir a conta' }).click(LOAD)
  await expect(page.getByText(/Este navegador não está salvando o jogo/)).toBeVisible()
  await expect(paper(page, 'Para começar')).toBeVisible()
})
