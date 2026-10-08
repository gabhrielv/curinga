import { expect, test } from '@playwright/test'
import { createRoom, signInAsGuest } from './fixtures'

test('the desktop poker table fills the screen, with its bar under it and nothing to scroll', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'layout A is the desktop table')
  await page.setViewportSize({ width: 1440, height: 900 })
  await signInAsGuest(page)
  await createRoom(page, { game: 'Poker', seats: 6, mode: 'Desligadas' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(page.getByText(/^Mão 1 de/)).toBeVisible()

  for (const [width, height] of [[1440, 900], [1920, 1080]] as const) {
    await page.setViewportSize({ width, height })
    await expect(page.locator('[data-layout="wide"]')).toBeVisible()
    const oval = (await page.locator('[data-reward="oval"]').boundingBox())!
    expect(oval.height / height).toBeGreaterThanOrEqual(0.55)
    const page_ = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }))
    expect(page_.w).toBeLessThanOrEqual(width)
    expect(page_.h).toBeLessThanOrEqual(height)
    // My cards lie on the felt, over the oval's lower half; the bar sits under the oval.
    const mine = (await page.locator('[data-place="felt"]').boundingBox())!
    expect(mine.y + mine.height / 2).toBeGreaterThan(oval.y + oval.height / 2)
    const bar = (await page.getByRole('region', { name: 'Seu lugar' }).getByText(/^Sua vez$|^Vez de /).boundingBox())!
    expect(bar.y).toBeGreaterThan(oval.y + oval.height)
  }

  // Short laptops: the table gets smaller so that the bar stays on screen, with nothing to scroll.
  for (const [width, height] of [[1366, 768], [1280, 720]] as const) {
    await page.setViewportSize({ width, height })
    await expect(page.locator('[data-layout="wide"]')).toBeVisible()
    const page_ = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }))
    expect(page_.w).toBeLessThanOrEqual(width)
    expect(page_.h).toBeLessThanOrEqual(height)
    const bar = (await page.getByRole('region', { name: 'Seu lugar' }).getByText(/^Sua vez$|^Vez de /).boundingBox())!
    expect(bar.y + bar.height).toBeLessThanOrEqual(height)
  }
})
