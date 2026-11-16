import { expect, test } from '@playwright/test'
import { createRoom, signInAsGuest } from './fixtures'

// Spec §6, Pausa: alone against bots, a pause stops the table (no bot moves, the clock stands still)
// until Continuar, and the P key does the same. Played at the 21, whose table every run draws (the
// poker table needs a GPU: PW_GPU=1).
// With a GPU (PW_GPU=1) the phone plays the 21 on the engine table, which this spec does not drive: it
// skips there. CI has no WebGL 2 (--disable-3d-apis), so it still runs it on the phone, on today's table.
test('a pause holds the table still until Continuar', async ({ page }, testInfo) => {
  test.skip(Boolean(process.env.PW_GPU) && testInfo.project.name === 'phone', 'the phone plays the engine table with a GPU')
  await signInAsGuest(page)
  await createRoom(page, { game: '21', seats: 3, mode: 'Desligadas' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  const round = page.getByText(/^Rodada \d+\/10$/)
  await expect(round).toBeVisible()

  await page.getByRole('button', { name: 'Pausar' }).click()
  const veil = page.getByRole('dialog', { name: 'Pausado' })
  await expect(veil).toContainText('Você pausou')
  const before = await round.textContent()
  const announced = await page.locator('[aria-live]').allTextContents()
  await page.waitForTimeout(2500) // bots act every 0.1 s in the E2E stack: nothing may happen
  expect(await round.textContent()).toBe(before)
  expect(await page.locator('[aria-live]').allTextContents()).toEqual(announced)

  await veil.getByRole('button', { name: 'Continuar' }).click()
  await expect(veil).toBeHidden()
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog', { name: 'Pausado' })).toBeVisible()
  await page.keyboard.press('p')
  await expect(page.getByRole('dialog', { name: 'Pausado' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible()
})
