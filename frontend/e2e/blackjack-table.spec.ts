import { expect, test, type Page } from '@playwright/test'
import { createRoom, type EngineTableLog, expectNoSideScroll, GONE, newPlayer, playUntilPodiumOnTheEngineTable, recordIntents, signInAsGuest, winners } from './fixtures'

// The 21 on the phone's engine table (spec 2026-11-09): one WebGL canvas, so it runs on this machine's
// GPU (PW_GPU=1). Without WebGL 2 (CI's --disable-3d-apis) the phone plays today's table, which
// room-match.spec.ts and the others drive.
test.skip(!process.env.PW_GPU, 'the 21 engine table draws on the GPU: PW_GPU=1')
test.skip(({ isMobile }) => !isMobile, 'the engine table is the phone\'s')

const table = (page: Page) => page.getByRole('region', { name: 'Mesa de 21' })
const bar = (page: Page) => page.getByRole('group', { name: 'Suas ações' })

/** A 21 room against bots, started, with the engine table drawn. */
async function sitAtTable(page: Page, seats: number, mode: 'Desligadas' | 'Aleatórias' | 'Draft'): Promise<string> {
  const me = await signInAsGuest(page)
  await createRoom(page, { game: '21', seats, mode })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(table(page)).toBeVisible()
  await expect(page.getByText('Preparando a mesa')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  return me
}

/** How green the canvas is at these points (fractions of it): the felt under the lamp. */
async function feltGreen(page: Page, points: [number, number][]): Promise<number> {
  const shot = (await page.locator('.bj-table canvas').screenshot()).toString('base64')
  return page.evaluate(async ({ shot, points }) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob())
    const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d')!
    g.drawImage(img, 0, 0)
    let green = 0
    for (const [u, v] of points) {
      const [r, gr, b] = g.getImageData(Math.round(u * img.width), Math.round(v * img.height), 1, 1).data
      if (gr! > r! + 12 && gr! > b! + 4 && gr! > 30) green++
    }
    return green / points.length
  }, { shot, points })
}
/** Plain felt at the betting time: beside the printed rule, clear of the seats and of my rail. */
const FELT: [number, number][] = [[0.5, 0.36], [0.38, 0.44], [0.62, 0.44], [0.5, 0.52]]

/** What every whole match on the engine table must have shown: my chips and plates, my signals, no side scroll. */
function expectPlayed(log: EngineTableLog, chaos = true): void {
  expect(log.bigBet).toBe(true)
  expect(log.bets).toBeGreaterThan(0)
  expect(log.tapHits).toBeGreaterThan(0)
  expect(log.swipeStands).toBeGreaterThan(0)
  // rounds 2, 5 and 8 deal everyone a chaos card, to be played on their turn; none with the chaos off
  if (chaos) expect(log.plays).toBeGreaterThan(0)
  else expect(log.plays).toBe(0)
  expect(log.sideScrollChecks).toBeGreaterThan(0)
}

// spec §9.1: a room plays the whole 21 on the engine table in each events mode, to the podium
for (const mode of ['Draft', 'Aleatórias', 'Desligadas'] as const) {
  test(`a match with two bots, events ${mode}, plays to the podium on the engine table by its plates, its chips and its signals`, async ({ page }) => {
    test.setTimeout(600_000)
    const intents = recordIntents(page)
    const me = await sitAtTable(page, 3, mode)
    const { width, height } = page.viewportSize()!
    expect(await page.locator('.bj-table canvas').boundingBox()).toEqual({ x: 0, y: 0, width, height })
    await expectNoSideScroll(page)

    expectPlayed(await playUntilPodiumOnTheEngineTable(page, intents, me), mode !== 'Desligadas')
    const crowned = await winners(page)
    expect(crowned.length).toBeGreaterThan(0)
    await expect(page.getByText('✓ Partida verificada')).toBeVisible()
    if (mode !== 'Draft') return

    // the rematch from the table's bar (the table holds the room's podium under it): a winner keeps the
    // Draft's card, which waits among my chaos cards
    await bar(page).getByRole('button', { name: 'Revanche' }).click()
    await expect(page.getByRole('status', { name: 'Caos' })).toContainText('Rodada 1 de 10')
    await expect(bar(page).getByRole('button', { name: /^Apostar/ })).toBeVisible()
    if (crowned.includes(me)) await expect(page.getByTestId('key-target-chaos-hand')).toBeVisible()
    await expectNoSideScroll(page)
  })
}

test('two friends on their phones and a bot, every event chosen, play to the podium on the engine table', async ({ page, browser }, testInfo) => {
  test.setTimeout(600_000)
  const hostIntents = recordIntents(page)
  const hostName = await signInAsGuest(page)
  const roomPath = await createRoom(page, { game: '21', seats: 3, mode: 'Escolhidas a dedo' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  const friendContext = await newPlayer(browser, testInfo)
  const friend = await friendContext.newPage()
  const friendIntents = recordIntents(friend)
  const friendName = await signInAsGuest(friend)
  await friend.goto(roomPath)
  await friend.getByRole('button', { name: 'Sentar' }).first().click()
  await expect(page.getByText(friendName)).toBeVisible()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  for (const p of [page, friend]) await expect(table(p)).toBeVisible()

  const logs = await Promise.all([playUntilPodiumOnTheEngineTable(page, hostIntents, hostName), playUntilPodiumOnTheEngineTable(friend, friendIntents, friendName)])
  logs.forEach((log) => expectPlayed(log))
  expect((await winners(page)).length).toBeGreaterThan(0)
  await expect(page.getByText('✓ Partida verificada')).toBeVisible()
  await friendContext.close()
})

test('the plates read as the mockup\'s: gold Josefin 700 at .82rem, the gold leaf in the room\'s ink, Pausar in gold', async ({ page }) => {
  await sitAtTable(page, 2, 'Desligadas')
  const style = (name: string) => bar(page).getByRole('button', { name, exact: true })
    .evaluate((el) => { const s = getComputedStyle(el); return { color: s.color, size: s.fontSize, weight: s.fontWeight } })
  await expect(bar(page).getByRole('button', { name: 'Repetir' })).toBeVisible()
  expect(await style('Repetir')).toEqual({ color: 'rgb(243, 221, 146)', size: '13.12px', weight: '700' })
  expect(await style('Apostar')).toEqual({ color: 'rgb(12, 22, 18)', size: '13.12px', weight: '700' })
  // the room's pause in the corner reads in the same gold
  const pause = await page.locator('.bj-corner').getByRole('button', { name: 'Pausar' })
    .evaluate((el) => { const s = getComputedStyle(el); return { color: s.color, weight: s.fontWeight } })
  expect(pause).toEqual({ color: 'rgb(243, 221, 146)', weight: '700' })
})

test('the 21 table draws again after the browser drops its WebGL context', async ({ page }) => {
  await sitAtTable(page, 2, 'Desligadas')
  await expect(bar(page).getByRole('button', { name: /^Apostar/ })).toBeVisible()
  await expect.poll(() => feltGreen(page, FELT), { timeout: 10_000 }).toBeGreaterThanOrEqual(0.75)
  await page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>('.bj-table canvas')!.getContext('webgl2')!
    const lose = gl.getExtension('WEBGL_lose_context')!
    ;(window as unknown as { __lose: WEBGL_lose_context }).__lose = lose
    lose.loseContext()
  })
  await page.waitForTimeout(500)
  expect(await feltGreen(page, FELT)).toBeLessThan(0.75) // the context is gone: nothing drawn
  await page.evaluate(() => (window as unknown as { __lose: WEBGL_lose_context }).__lose.restoreContext())
  await expect.poll(() => feltGreen(page, FELT), { timeout: 10_000 }).toBeGreaterThanOrEqual(0.75)
  await expect(page.getByRole('alert')).toHaveCount(0)
  // and the round goes on: a bet from the tray reaches the server
  await page.getByTestId('key-target-tray-25').click()
  await bar(page).getByRole('button', { name: 'Apostar 25' }).click()
  await expect(bar(page).getByRole('button', { name: 'Pedir' })).toBeEnabled({ timeout: 30_000 })
})

test('turning the phone swaps the table and the round goes on', async ({ page }) => {
  const intents = recordIntents(page)
  await sitAtTable(page, 2, 'Desligadas')
  // a chip in my circle, not sent: the other table starts its bet from zero
  await page.getByTestId('key-target-tray-25').click()
  await expect(bar(page).getByRole('button', { name: 'Apostar 25' })).toBeEnabled()

  // turned sideways the phone is no phone's table: today's table takes the round where it is
  await page.setViewportSize({ width: 740, height: 360 })
  await expect(table(page)).toHaveCount(0)
  await expect(page.getByText('Rodada 1/10')).toBeVisible()
  const domBet = page.getByRole('button', { name: /^Apostar \d+$/ })
  await expect(domBet).toBeEnabled()
  expect(intents).not.toContain('bet')
  await domBet.click()
  await expect.poll(() => intents).toContain('bet')

  // turned back, the engine table opens on the round as it is: my turn comes and my plates work (a natural
  // 21 asks me nothing: the bot plays and the round ends on its own, as the deal sometimes has it)
  await page.setViewportSize({ width: 360, height: 740 })
  await expect(table(page)).toBeVisible()
  await expect(page.getByText(/^Rodada [12] de 10$/)).toBeVisible()
  const stand = bar(page).getByRole('button', { name: 'Parar' })
  const nextRound = page.getByText('Rodada 2 de 10')
  // (a plate not drawn yet makes isEnabled throw after GONE: that reads as "not yet", and the poll goes on)
  const standing = () => stand.isEnabled(GONE).catch(() => false)
  await expect.poll(async () => (await standing()) || (await nextRound.isVisible()), { timeout: 30_000 }).toBe(true)
  if (await standing()) {
    await stand.click()
    await expect.poll(() => intents).toContain('stand')
  }
  // the round ends and the next bets open on the same table
  await expect(nextRound).toBeVisible({ timeout: 30_000 })
  await expect(bar(page).getByRole('button', { name: /^Apostar/ })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expectNoSideScroll(page)
})
