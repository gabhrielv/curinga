import { expect, test } from '@playwright/test'
import { createRoom, GONE, newPlayer, signInAsGuest } from './fixtures'

// CI runs the API with CURINGA_RECONNECT_GRACE_SECONDS=5 (the product default is 90).
const GRACE_MS = Number(process.env.E2E_GRACE_SECONDS ?? 5) * 1000

// With a GPU (PW_GPU=1) the phone plays the 21 on the engine table, which this spec does not drive: it
// skips there. CI has no WebGL 2 (--disable-3d-apis), so it still runs it on the phone, on today's table.
test('a friend who drops comes back to the same seat, and after the grace a bot plays for them', async ({ page, browser }, testInfo) => {
  test.skip(Boolean(process.env.PW_GPU) && testInfo.project.name === 'phone', 'the phone plays the engine table with a GPU')
  await signInAsGuest(page)
  const roomPath = await createRoom(page, { seats: 2, mode: 'Desligadas' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()

  const friendContext = await newPlayer(browser, testInfo)
  let friend = await friendContext.newPage()
  const friendName = await signInAsGuest(friend)
  await friend.goto(roomPath)
  await friend.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(friend.getByText('Rodada 1/10')).toBeVisible()

  // Within the grace: closing and reopening the page keeps the seat and shows the current table.
  await friend.close()
  friend = await friendContext.newPage()
  await friend.goto(roomPath)
  await expect(friend.getByRole('region', { name: friendName, exact: true })).toContainText('(Você)')
  await expect(friend.getByText(/Rodada \d+\/10/)).toBeVisible()
  await expect(page.getByRole('region', { name: friendName, exact: true })).toBeVisible()

  // Past the grace: the seat is marked as played by a bot and the match goes on.
  await friend.close()
  await expect(page.getByRole('region', { name: `${friendName} (bot jogando)` })).toBeVisible({ timeout: GRACE_MS + 15_000 })
  const round = async () => Number((await page.getByText(/^Rodada \d+\/10$/).textContent())!.match(/Rodada (\d+)/)![1])
  const before = await round()
  for (let i = 0; i < 60 && (await round()) === before; i++) {
    const bet = page.getByRole('button', { name: /^Apostar \d+$/ })
    const stand = page.getByRole('button', { name: 'Parar', exact: true })
    if (await bet.isVisible().catch(() => false)) await bet.click(GONE).catch(() => {})
    else if (await stand.isVisible().catch(() => false)) await stand.click(GONE).catch(() => {})
    await page.waitForTimeout(500)
  }
  expect(await round()).toBeGreaterThan(before)
  await friendContext.close()
})
