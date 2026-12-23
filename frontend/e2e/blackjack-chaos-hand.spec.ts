import { expect, test, type Page } from '@playwright/test'
import { routeBlackjackMatch, signInAsGuest } from './fixtures'

// My chaos cards on the 21's engine table (DESIGN.md §12, "The cards on my own turn"), in the real browser
// against the engine's own views through a routed WebSocket: which cards a room deals is the shoe's, and a
// test-only seed would weaken the commit-reveal. The table runs on the GPU (PW_GPU=1), on the phone.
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
const cartouche = (page: Page) => page.getByRole('status', { name: 'Caos' })
const bar = (page: Page) => page.getByRole('group', { name: 'Suas ações' })

/** My cards opened, and the one at `index` read. */
async function read(page: Page, index: number, name: string) {
  await page.getByTestId('key-target-chaos-hand').click()
  await page.getByTestId(`key-target-chaos-${index}`).click()
  const panel = page.getByRole('dialog', { name })
  await expect(panel).toBeVisible()
  return panel
}

test('I read a card while another player plays, its whole rule on the screen', async ({ page }) => {
  const match = await openTable(page, 'gala_win', 6) // the first seat's turn
  const panel = await read(page, 0, 'Rodada de gala')
  await expect(panel).toContainText('Se a mão escolhida vencer, paga 2 para 1.')
  await expect(panel).toContainText('Jogue na sua vez.')
  await expect(panel.getByRole('button')).toHaveText(['Voltar'])
  const box = (await panel.boundingBox())!, { width, height } = page.viewportSize()!
  expect([box.x >= 0, box.y >= 0, box.x + box.width <= width, box.y + box.height <= height]).toEqual([true, true, true, true])
  await panel.getByRole('button', { name: 'Voltar' }).click()
  await expect(panel).toBeHidden()
  expect(match.sent).toEqual([])
})

test('on my turn I play a card of mine from where I read it', async ({ page }) => {
  const match = await openTable(page, 'gala_win', 8)
  // Guardar puts it back
  let panel = await read(page, 0, 'Rodada de gala')
  await panel.getByRole('button', { name: 'Guardar' }).click()
  await expect(panel).toBeHidden()
  await page.getByTestId('key-target-chaos-0').click()
  panel = page.getByRole('dialog', { name: 'Rodada de gala' })
  await panel.getByRole('button', { name: 'Jogar' }).click()
  await expect.poll(() => match.sent).toEqual([{ kind: 'play_card', index: 0 }])
  // it is gone from my cards, and the turn is still mine
  await expect(page.getByTestId('key-target-chaos-hand')).toHaveCount(0)
  await expect(bar(page).getByRole('button', { name: 'Parar' })).toBeEnabled()
})

test('a card for the whole table asks for its number, and the cartouche says the rule and who played it', async ({ page }) => {
  const match = await openTable(page, 'limit_19_table', 7)
  const panel = await read(page, 0, 'Limite móvel')
  await expect(panel.getByRole('button')).toHaveText(['Limite 19', 'Limite 25', 'Guardar'])
  await panel.getByRole('button', { name: 'Limite 19' }).click()
  await expect.poll(() => match.sent).toEqual([{ kind: 'play_card', index: 0, choice: 19 }])
  await expect(cartouche(page)).toContainText('Limite 19', { timeout: 15_000 })
  await expect(cartouche(page)).toContainText('Para a mesa toda · você')
})

test('with my hand split, a card asks which hand it is for', async ({ page }) => {
  const match = await openTable(page, 'gala_split_choice', 10) // my first hand stood, the second in play
  const panel = await read(page, 0, 'Rodada de gala')
  await panel.getByRole('button', { name: 'Jogar' }).click()
  const which = page.getByRole('dialog', { name: 'Para qual mão?' })
  await expect(which).toBeVisible()
  expect(match.sent).toEqual([])
  await which.getByRole('button', { name: /^Mão 1 · / }).click()
  await expect.poll(() => match.sent).toEqual([{ kind: 'play_card', index: 0, hand: 0 }])
})

test('a card busts my hand: Usar seguro plays the Seguro and the card goes back', async ({ page }) => {
  const match = await openTable(page, 'insurance_bust', 9) // a king on my 15
  await expect(bar(page).getByRole('button')).toHaveText(['Deixar', 'Usar seguro'])
  await bar(page).getByRole('button', { name: 'Usar seguro' }).click()
  await expect.poll(() => match.sent).toEqual([{ kind: 'play_card', index: 0 }])
  await expect(page.locator('.bj-pot')).toContainText('Você tem 15', { timeout: 15_000 })
  await expect(bar(page).getByRole('button', { name: 'Parar' })).toBeEnabled()
})

test('with a full hand at the match\'s end I discard an old card for the Draft\'s', async ({ page }) => {
  const match = await openTable(page, 'draft_won_fourth_card', 25) // I won the Draft's card as my 4th
  await expect(page.getByTestId('key-target-chaos-3')).toBeVisible()
  await expect(page.getByRole('timer')).toHaveText(/Mão cheia:\s*descarte uma/)
  // the cartouche says how to make room, whole on its line
  const said = cartouche(page).locator('.bj-chaos-desc')
  await expect(said).toHaveText('Toque numa das antigas para descartar')
  expect(await said.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  // the new card stays: a tap on it says so and lifts nothing
  await page.getByTestId('key-target-chaos-3').click()
  await expect(cartouche(page)).toContainText('A nova entra; descarte uma das antigas')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // an old one goes
  await page.getByTestId('key-target-chaos-0').click()
  const panel = page.getByRole('dialog', { name: 'Limite móvel' })
  await expect(panel).toContainText('Descartar esta carta para ficar com a nova?')
  await panel.getByRole('button', { name: 'Descartar' }).click()
  await expect.poll(() => match.sent).toEqual([{ kind: 'discard_card', index: 0 }])
})
