import { expect, test } from '@playwright/test'
import { createRoom, expectNoSideScroll, newPlayer, playChaosUntilPodium, playPokerUntilPodium, signInAsGuest, winners } from './fixtures'

// The poker table is one WebGL canvas: these matches run on this machine's GPU (PW_GPU=1).
test.skip(!process.env.PW_GPU, 'the poker table draws on the GPU: PW_GPU=1')

test('two friends and four bots play poker on the engine table to the podium, and the seed verifies', async ({ page, browser }, testInfo) => {
  test.setTimeout(1_800_000) // up to 30 hands at six seats, each staged in real time on two tables sharing the GPU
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
  await expect(page.getByText(/^A Rocha: /)).toHaveCount(1)
  await expect(page.getByText(/^Suas cartas: .+, .+$/)).toHaveCount(1)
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

test('a match with chaos on plays every card it is dealt to the podium', async ({ page }, testInfo) => {
  test.setTimeout(900_000) // the table stages every hand in real time
  // Every error envelope the server sends this browser, whether or not a toast shows it.
  const errors: string[] = []
  page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => {
    const text = typeof payload === 'string' ? payload : payload.toString()
    try {
      if ((JSON.parse(text) as { type?: string }).type === 'error') errors.push(text)
    } catch { /* not JSON */ }
  }))
  await signInAsGuest(page)
  // Three seats against two bots: an Espiã asks whom to spy while both are in the hand.
  await createRoom(page, { game: 'Poker', seats: 3, mode: 'Aleatórias', chips: 2000, hands: 30 })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(page.getByText('Mão 1 de 30')).toBeVisible()

  // Folding to any raise keeps me in the match to hand 3, where the first chaos cards are dealt.
  const plays = await playChaosUntilPodium(page)
  testInfo.annotations.push({ type: 'chaos plays', description: JSON.stringify(plays) })
  console.log(`[${testInfo.project.name}] chaos plays: ${JSON.stringify(plays)}`)
  expect(plays.length).toBeGreaterThan(0)
  expect(errors).toEqual([])
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect((await winners(page)).length).toBeGreaterThan(0)
  await expect(page.getByText('✓ Partida verificada')).toBeVisible()
})
