import { expect, test, type Page } from '@playwright/test'
import { routeMatch, signInAsGuest } from './fixtures'

// The chaos choices (spec F2 §7.4) played in the real browser on the real table, against the engine's own
// views through a routed WebSocket: no server seed can force a Coringa or an Espiã, and a test-only seed
// would weaken the commit-reveal (plan decision 12). The poker table runs on the GPU (PW_GPU=1).
test.skip(!process.env.PW_GPU, 'the poker table draws on the GPU: PW_GPU=1')

/** Opens my chaos card (the plates' button on the desktop, the card on the felt on the phone) and plays it. */
async function playMyCard(page: Page, phone: boolean, name: string): Promise<void> {
  if (phone) await page.getByTestId('key-target-chaos-0').click()
  else await page.getByRole('group', { name: 'Suas cartas de caos' }).getByRole('button', { name }).click()
  await page.getByRole('dialog', { name }).getByRole('button', { name: 'Jogar a carta' }).click()
}

async function openTable(page: Page, scenario: string, from: number) {
  await signInAsGuest(page)
  const match = await routeMatch(page, scenario, { from })
  await page.goto(match.path)
  await expect(page.getByRole('region', { name: 'Mesa de poker' })).toBeVisible()
  await expect(page.getByText('Preparando a mesa…')).toHaveCount(0)
  return match
}

test('I choose my Coringa\'s card on the table', async ({ page }, testInfo) => {
  const phone = testInfo.project.name === 'phone'
  const match = await openTable(page, 'wild_on_the_flop', 3) // the flop is out; my turn, my Coringa in hand
  await expect(page.getByRole('group', { name: 'Suas ações' }).getByRole('button', { name: 'Desistir' })).toBeEnabled()
  await playMyCard(page, phone, 'Coringa')
  await expect(page.getByRole('dialog', { name: 'Qual carta da mesa vira o seu curinga?' })).toBeVisible()
  // the card the engine's next view made my wild, tapped on the table itself
  const wild = match.scenario.views[4]!.seats[match.scenario.seat]!.wild!
  const k = match.scenario.views[3]!.board.indexOf(wild)
  await page.getByTestId(`key-target-board-${k}`).click()
  await expect.poll(() => match.sent).toEqual([{ kind: 'play_card', index: 0, card: wild }])
  // the next view comes: the cartouche names my Coringa
  await expect(page.getByRole('status', { name: 'Caos' })).toHaveText(/Coringa \([^)]*você/)
})

test('my Coringa waits for the board', async ({ page }, testInfo) => {
  const phone = testInfo.project.name === 'phone'
  const match = await openTable(page, 'wild_preflop', 0) // preflop, my turn: the Coringa in my hand is not playable yet
  await expect(page.getByRole('group', { name: 'Suas ações' }).getByRole('button', { name: 'Desistir' })).toBeEnabled()
  if (phone) await page.getByTestId('key-target-chaos-0').click()
  else {
    // aria-disabled, not disabled: the plate stays focusable and a tap says why it waits (Playwright counts it as
    // not enabled, so the click is forced)
    const plate = page.getByRole('group', { name: 'Suas cartas de caos' }).getByRole('button', { name: 'Coringa' })
    await expect(plate).toHaveAttribute('aria-disabled', 'true')
    await plate.click({ force: true })
  }
  await expect(page.locator('.pk-toast')).toHaveText('O Coringa só vale com cartas na mesa')
  await expect(page.getByRole('dialog', { name: 'Coringa' })).toHaveCount(0)
  expect(match.sent).toEqual([])
})

test('I choose whom to spy', async ({ page }, testInfo) => {
  const phone = testInfo.project.name === 'phone'
  const match = await openTable(page, 'spy_multiway', 0) // two opponents in the hand: the Espiã asks whom
  await expect(page.getByRole('group', { name: 'Suas ações' }).getByRole('button', { name: 'Desistir' })).toBeEnabled()
  await playMyCard(page, phone, 'Carta espiã')
  await expect(page.getByRole('dialog', { name: 'Quem você quer espiar?' })).toBeVisible()
  const spied = match.scenario.views[1]!.you!.spied!
  await page.getByTestId(`key-target-seat-${spied.seat}`).click()
  await expect.poll(() => match.sent).toEqual([{ kind: 'play_card', index: 0, target: spied.seat }])
  // the spied card shows only to me, at its place among the target's cards
  await expect(page.getByText(new RegExp(`^A ${spied.index + 1}ª carta de .+ é `))).toHaveCount(1)
})
