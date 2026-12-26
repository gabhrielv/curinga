import { expect, type Page } from '@playwright/test'
import { paper } from '../run-fixtures'
import { test } from './fixtures'

/** What went wrong on the page without anybody seeing it. A deep link's own 404 is how GitHub Pages opens it: the console
 * tells of it with no address, so a file that is missing is told by its answer. */
function watch(page: Page, site: string): string[] {
  const wrong: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) wrong.push(message.text())
  })
  page.on('pageerror', (error) => wrong.push(String(error)))
  page.on('request', (request) => {
    if (!request.url().startsWith(site) && !request.url().startsWith('data:')) wrong.push(`asked ${request.url()}`)
  })
  page.on('response', (response) => {
    if (response.status() >= 400 && !response.request().isNavigationRequest()) wrong.push(`${response.status()} ${response.url()}`)
  })
  return wrong
}

test('a deep link opens, a reload comes back, and the site asks nothing of anybody else', async ({ page, baseURL }) => {
  const wrong = watch(page, baseURL!)
  await page.goto('./run')
  await page.getByRole('button', { name: 'Abrir a conta' }).click({ timeout: 60_000 })
  await expect(paper(page, 'Para começar')).toBeVisible()

  await page.goto('./')
  await page.getByRole('button', { name: 'Escolher o jogo' }).click()
  await page.getByRole('button', { name: 'Xadrez' }).click()
  await page.getByRole('button', { name: 'Jogar', exact: true }).click()
  const board = page.getByRole('region', { name: 'Mesa de xadrez' })
  await expect(board).toBeVisible({ timeout: 60_000 })
  expect(page.url()).toContain('/curinga/r/')
  await page.reload()
  await expect(board).toBeVisible({ timeout: 60_000 })
  expect(wrong).toEqual([])
})
