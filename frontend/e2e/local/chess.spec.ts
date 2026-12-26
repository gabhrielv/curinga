import { expect } from '@playwright/test'
import { test } from './fixtures'

test('normal chess is played by Stockfish, that comes with the first match of chess', async ({ page, context }) => {
  const asked: string[] = []
  const told: string[] = []
  context.on('request', (request) => void (request.url().includes('stockfish') && asked.push(request.url())))
  page.on('console', (message) => void (message.text().includes('Stockfish') && told.push(message.text()))) // Python tells when it failed
  await page.goto('./')
  await expect(page.getByRole('link', { name: 'Nova run' })).toBeVisible({ timeout: 60_000 })
  expect(asked).toEqual([]) // nobody else pays for it

  await page.getByRole('button', { name: 'Escolher o jogo' }).click()
  await page.getByRole('button', { name: 'Xadrez' }).click()
  await page.getByLabel('Nível da IA').selectOption('strong')
  await page.getByRole('button', { name: 'Desligadas' }).click()
  await page.getByRole('button', { name: 'Jogar', exact: true }).click()
  const square = (name: string) => page.getByRole('gridcell', { name: new RegExp(`^${name}`) })
  const mine = page.locator('.chess-me')
  // moves no opening book knows
  for (const [from, to] of [['a2', 'a3'], ['h2', 'h3'], ['a3', 'a4']] as const) {
    await expect(mine).toContainText('Sua vez', { timeout: 60_000 })
    await square(from).click()
    await square(to).click()
    await expect(square(to)).toHaveAccessibleName(/peão branco/)
  }
  await expect(mine).toContainText('Sua vez')
  expect(asked.filter((url) => url.endsWith('.wasm')).length).toBeGreaterThan(0)
  expect(told).toEqual([])
})
