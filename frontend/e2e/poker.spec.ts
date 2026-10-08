import { expect, test } from '@playwright/test'
import { createRoom, expectNoSideScroll, newPlayer, playPokerUntilPodium, signInAsGuest, winners } from './fixtures'

test('two friends and four bots play poker at the oval table to the podium, and the seed verifies', async ({ page, browser }, testInfo) => {
  await signInAsGuest(page)
  // Six seats: the fullest table must fit a 360 px phone without side scroll.
  const roomPath = await createRoom(page, { game: 'Poker', seats: 6, mode: 'Aleatórias' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()

  const friendContext = await newPlayer(browser, testInfo)
  const friend = await friendContext.newPage()
  const friendName = await signInAsGuest(friend)
  await friend.goto(roomPath)
  await friend.getByRole('button', { name: 'Sentar' }).first().click()
  await expect(page.getByText(friendName)).toBeVisible()

  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(page.getByText('Mão 1 de 30')).toBeVisible()
  await expect(friend.getByText('Mão 1 de 30')).toBeVisible()
  // The bot seat carries its personality's name, and each player sees their own two cards.
  await expect(page.getByRole('region', { name: 'A Rocha', exact: true })).toBeVisible()
  await expect(page.getByTestId('hand-name')).toBeVisible()
  await expectNoSideScroll(page)

  const [host, guest] = await Promise.all([playPokerUntilPodium(page), playPokerUntilPodium(friend)])
  expect(host.actions + guest.actions).toBeGreaterThan(0)
  if (testInfo.project.name === 'phone') expect(host.sideScrollChecks).toBeGreaterThan(0)
  expect((await winners(page)).length).toBeGreaterThan(0)

  // The seed is revealed at the end and both players' browsers check it against the commitment.
  await expect(page.getByText('✓ Partida verificada')).toBeVisible()
  await expect(friend.getByText('✓ Partida verificada')).toBeVisible()
  await friendContext.close()
})
