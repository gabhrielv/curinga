import { expect, test, type Page } from '@playwright/test'
import { routeBlackjackMatch, signInAsGuest } from './fixtures'

// My chaos hand on the 21's engine table (spec 2026-11-09 §5.10), in the real browser against the
// engine's own views through a routed WebSocket: a first match never has chaos cards in hand (they come
// from a Draft won earlier in the room's series), and a test-only seed would weaken the commit-reveal
// (plan decision 12). The table runs on the GPU (PW_GPU=1), on the phone.
test.skip(!process.env.PW_GPU, 'the 21 engine table draws on the GPU: PW_GPU=1')
test.skip(({ isMobile }) => !isMobile, 'the engine table is the phone\'s')

async function openTable(page: Page, scenario: string, from: number) {
  await signInAsGuest(page)
  const match = await routeBlackjackMatch(page, scenario, { from })
  await page.goto(match.path)
  await expect(page.getByRole('region', { name: 'Mesa de 21' })).toBeVisible()
  await expect(page.getByText('Preparando a mesa')).toHaveCount(0)
  return match
}

test('while bets are open I lift a chaos card from my fan and play it', async ({ page }) => {
  const match = await openTable(page, 'play_card_me', 0) // round 1, bets open: Limite móvel and Dealer bêbado in hand
  await expect(page.getByTestId('key-target-chaos-1')).toBeVisible()
  // Guardar puts it back
  await page.getByTestId('key-target-chaos-0').click()
  const panel = page.getByRole('dialog', { name: 'Limite móvel' })
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: 'Guardar' }).click()
  await expect(panel).toBeHidden()
  expect(match.sent).toEqual([])
  // Jogar plays it
  await page.getByTestId('key-target-chaos-0').click()
  await panel.getByRole('button', { name: 'Jogar' }).click()
  await expect.poll(() => match.sent).toEqual([{ kind: 'play_card', index: 0 }])
  // the next views come: the cartouche announces my card for the next round, and one card stays in the fan
  await expect(page.locator('.bj-next')).toHaveText(/^Na próxima: Limite móvel.* · sua/)
  await expect(page.getByTestId('key-target-chaos-1')).toHaveCount(0)
  await expect(page.getByTestId('key-target-chaos-0')).toBeVisible()
})

test('with a full hand at the match\'s end I discard an old card for the Draft\'s', async ({ page }) => {
  const match = await openTable(page, 'draft_won_fourth_card', 24) // I won the Draft's card as my 4th
  await expect(page.getByTestId('key-target-chaos-3')).toBeVisible()
  await expect(page.getByRole('timer')).toHaveText(/Mão cheia:\s*descarte uma/)
  // the cartouche says how to make room, whole on its line
  const said = page.getByRole('status', { name: 'Caos' }).locator('.bj-chaos-desc')
  await expect(said).toHaveText('Toque numa das antigas para descartar')
  expect(await said.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  // the new card stays: a tap on it says so and lifts nothing
  await page.getByTestId('key-target-chaos-3').click()
  await expect(page.getByRole('status', { name: 'Caos' })).toContainText('A nova entra; descarte uma das antigas')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // an old one goes
  await page.getByTestId('key-target-chaos-0').click()
  const panel = page.getByRole('dialog', { name: 'Limite móvel' })
  await expect(panel).toContainText('Descartar esta carta para ficar com a nova?')
  await panel.getByRole('button', { name: 'Descartar' }).click()
  await expect.poll(() => match.sent).toEqual([{ kind: 'discard_card', index: 0 }])
})
