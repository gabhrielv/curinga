import { expect, test, type Page } from '@playwright/test'
import { createRoom, expectNoSideScroll, playUntilPodium, playUntilPodiumOnTheEngineTable, recordIntents, routeBlackjackMatch, signInAsGuest, winners } from './fixtures'

// The 21's first wave in every room (rules_version 8). On the phone's engine table, against the engine's
// own views through a routed WebSocket (plan decision 12: a card in hand needs a Draft won earlier, and a
// test-only seed would weaken the commit-reveal): a card played from my hand, Render, a free split. Then on
// the real stack, desktop and phone: a room choosing only the six new cards plays to the podium with bots.

const SIX = ['Rodada de gala', 'Regra dos cinco', 'Bandeira branca', 'Divisão livre', 'Carta virada', 'Curinga']
const bar = (page: Page) => page.getByRole('group', { name: 'Suas ações' })

test.describe('on the engine table, the engine\'s views', () => {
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

  test('I play Rodada de gala from my hand while bets are open', async ({ page }) => {
    const match = await openTable(page, 'play_gala_me', 0) // round 1, bets open: Rodada de gala and Limite móvel in hand
    await page.getByTestId('key-target-chaos-0').click()
    const panel = page.getByRole('dialog', { name: 'Rodada de gala' })
    await expect(panel).toBeVisible()
    await panel.getByRole('button', { name: 'Jogar' }).click()
    await expect.poll(() => match.sent).toEqual([{ kind: 'play_card', index: 0 }])
    await expect(page.locator('.bj-next')).toHaveText(/^Na próxima: Rodada de gala.* · sua/)
  })

  test('under the Bandeira branca, Render gives my hand up', async ({ page }) => {
    const match = await openTable(page, 'flag_me', 8) // my 16 against a ten, the flag by my circle
    await bar(page).getByRole('button', { name: 'Render' }).click()
    await expect.poll(() => match.sent).toEqual([{ kind: 'surrender' }])
  })

  test('under the Divisão livre, a king and a seven split', async ({ page }) => {
    const match = await openTable(page, 'free_split_differ', 8)
    await bar(page).getByRole('button', { name: 'Dividir' }).click()
    await expect.poll(() => match.sent).toEqual([{ kind: 'split' }])
  })
})

test('a 21 room choosing only the six new cards plays to the podium with bots, with no console error', async ({ page }, testInfo) => {
  test.setTimeout(600_000)
  const phone = testInfo.project.name === 'phone'
  const engine = phone && Boolean(process.env.PW_GPU)
  const intents = recordIntents(page)
  const me = await signInAsGuest(page)
  // from here on (before it, the sign-in page's "who am I?" answers 401, as it should)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await createRoom(page, { game: '21', seats: 4, mode: 'Escolhidas a dedo', cards: SIX })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  if (engine) {
    await expect(page.getByRole('region', { name: 'Mesa de 21' })).toBeVisible()
    await expect(page.getByText('Preparando a mesa')).toHaveCount(0)
    const log = await playUntilPodiumOnTheEngineTable(page, intents, me)
    expect(log.sideScrollChecks).toBeGreaterThan(0)
  } else {
    await expect(page.getByText('Rodada 1/10')).toBeVisible()
    const log = await playUntilPodium(page)
    expect(log.bets).toBeGreaterThan(0)
    if (phone) expect(log.sideScrollChecks).toBeGreaterThan(0)
  }
  if (phone) await expectNoSideScroll(page)
  expect((await winners(page)).length).toBeGreaterThan(0)
  await expect(page.getByText('✓ Partida verificada')).toBeVisible()
  expect(errors).toEqual([])
})
