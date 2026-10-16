import { expect, test } from '@playwright/test'
import { createRoom, signInAsGuest } from './fixtures'

// Spec §6, Pausa: alone against bots, a pause stops the table (no bot moves, the clock stands still)
// until Continuar, and the P key does the same.
test('a pause holds the table still until Continuar', async ({ page }) => {
  await signInAsGuest(page)
  await createRoom(page, { game: 'Poker', seats: 3, mode: 'Desligadas' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(page.getByText(/^Mão 1 de/)).toBeVisible()

  await page.getByRole('button', { name: 'Pausar' }).click()
  const veil = page.getByRole('dialog', { name: 'Pausado' })
  await expect(veil).toContainText('Você pausou')
  const table = page.locator('[data-reward="table"]')
  const before = await table.getAttribute('data-hand')
  const announced = await page.locator('[aria-live]').allTextContents()
  await page.waitForTimeout(2500) // bots act every 0.1 s in the E2E stack: nothing may happen
  expect(await table.getAttribute('data-hand')).toBe(before)
  expect(await page.locator('[aria-live]').allTextContents()).toEqual(announced)

  await veil.getByRole('button', { name: 'Continuar' }).click()
  await expect(veil).toBeHidden()
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog', { name: 'Pausado' })).toBeVisible()
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog', { name: 'Pausado' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible()
})
