import { expect, test } from '@playwright/test'
import { createRoom, expectNoSideScroll, newPlayer, playPokerUntilPodium, signInAsGuest, winners } from './fixtures'

test('two friends and four bots play poker at the oval table to the podium, and the replay verifies', async ({ page, browser }, testInfo) => {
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

  // Replays are public: a stranger checks the seed and steps to a finished hand.
  const href = await page.getByRole('link', { name: 'Ver replay' }).getAttribute('href')
  const strangerContext = await newPlayer(browser, testInfo)
  const stranger = await strangerContext.newPage()
  await stranger.goto(href!)
  await expect(stranger.getByRole('status')).toContainText('Baralho verificado')
  const slider = stranger.getByRole('slider')
  await slider.fill(String(await slider.getAttribute('max')))
  await expect(stranger.getByRole('region', { name: /^Resultado da mão \d+$/ })).toBeVisible()
  await strangerContext.close()
  await friendContext.close()
})
