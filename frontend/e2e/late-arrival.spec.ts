import { expect, test } from '@playwright/test'
import { createRoom, newPlayer, playUntilPodium, signInAsGuest } from './fixtures'

// With a GPU (PW_GPU=1) the phone plays the 21 on the engine table, which this spec does not drive: it
// skips there. CI has no WebGL 2 (--disable-3d-apis), so it still runs it on the phone, on today's table.
test('someone who arrives during a match waits in the lobby, and everyone sees the seed verified', async ({ page, browser }, testInfo) => {
  test.skip(Boolean(process.env.PW_GPU) && testInfo.project.name === 'phone', 'the phone plays the engine table with a GPU')
  await signInAsGuest(page)
  const roomPath = await createRoom(page, { seats: 2, mode: 'Aleatórias' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(page.getByText('Rodada 1/10')).toBeVisible()

  // There are no spectators: the late arrival never sees the table, only the lobby's notice.
  const lateContext = await newPlayer(browser, testInfo)
  const late = await lateContext.newPage()
  await signInAsGuest(late)
  await late.goto(roomPath)
  await expect(late.getByText('Partida em andamento: você entra na próxima.')).toBeVisible()
  await expect(late.getByText('Rodada 1/10')).toHaveCount(0)

  await playUntilPodium(page)
  await expect(page.getByText('✓ Partida verificada')).toBeVisible()
  await expect(late.getByText('✓ Partida verificada')).toBeVisible()
  await expect(late.getByRole('button', { name: 'Sentar' }).first()).toBeVisible()
  await lateContext.close()
})
