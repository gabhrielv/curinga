import { expect, test } from '@playwright/test'
import { createRoom, expectNoSideScroll, newPlayer, playUntilPodium, signInAsGuest, winners } from './fixtures'

// With a GPU (PW_GPU=1) the phone plays the 21 on the engine table, which this spec does not drive: it
// skips there. CI has no WebGL 2 (--disable-3d-apis), so it still runs it on the phone, on today's table.
test('two friends and a bot play a 10-round draft match, and the winner keeps the draft card in the rematch', async ({ page, browser }, testInfo) => {
  test.skip(Boolean(process.env.PW_GPU) && testInfo.project.name === 'phone', 'the phone plays the engine table with a GPU')
  const hostName = await signInAsGuest(page)
  const roomPath = await createRoom(page, { seats: 3, mode: 'Draft' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()

  const friendContext = await newPlayer(browser, testInfo)
  const friend = await friendContext.newPage()
  const friendName = await signInAsGuest(friend)
  await friend.goto(roomPath)
  await friend.getByRole('button', { name: 'Sentar' }).first().click()
  await expect(page.getByText(friendName)).toBeVisible()

  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(page.getByText('Rodada 1/10')).toBeVisible()
  await expect(friend.getByText('Rodada 1/10')).toBeVisible()
  await expectNoSideScroll(page)

  const [hostLog, friendLog] = await Promise.all([playUntilPodium(page), playUntilPodium(friend)])
  expect(hostLog.bets + friendLog.bets).toBeGreaterThan(0)
  if (testInfo.project.name === 'phone') expect(hostLog.sideScrollChecks).toBeGreaterThan(0)

  const crowned = await winners(page)
  expect(crowned.length).toBeGreaterThan(0)
  // The seed is revealed at the end and checked in the browser against the commitment.
  await expect(page.getByText('✓ Partida verificada')).toBeVisible()

  // Rematch: the series keeps each winner's chaos hand (the draft stake goes to the winners).
  await page.getByRole('button', { name: 'Revanche' }).click()
  await expect(page.getByText('Rodada 1/10')).toBeVisible()
  for (const [player, name] of [[page, hostName], [friend, friendName]] as const) {
    const hand = player.getByRole('heading', { name: 'Suas cartas de caos' })
    if (crowned.includes(name)) await expect(hand).toBeVisible()
    else await expect(hand).toHaveCount(0)
  }
  await expectNoSideScroll(page)
  await friendContext.close()
})
