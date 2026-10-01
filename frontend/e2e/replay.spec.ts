import { expect, test } from '@playwright/test'
import { createRoom, newPlayer, playUntilPodium, signInAsGuest } from './fixtures'

test('the replay of a finished match verifies its seed in the browser and steps through it', async ({ page, browser }, testInfo) => {
  await signInAsGuest(page)
  await createRoom(page, { seats: 2, mode: 'Aleatórias' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await playUntilPodium(page)
  const href = await page.getByRole('link', { name: 'Ver replay' }).getAttribute('href')
  expect(href).toMatch(/^\/replay\/[0-9a-f-]{36}$/)

  // Replays are public: a stranger without an account opens the link.
  const strangerContext = await newPlayer(browser, testInfo)
  const stranger = await strangerContext.newPage()
  await stranger.goto(href!)
  await expect(stranger.getByRole('status')).toContainText('Baralho verificado')
  await expect(stranger.getByText(/^Passo 1\/\d+$/)).toBeVisible()
  await stranger.getByRole('button', { name: 'Próximo' }).click()
  await expect(stranger.getByText(/^Passo 2\/\d+$/)).toBeVisible()
  await stranger.getByRole('button', { name: 'Anterior' }).click()
  await expect(stranger.getByText(/^Passo 1\/\d+$/)).toBeVisible()
  await strangerContext.close()
})
