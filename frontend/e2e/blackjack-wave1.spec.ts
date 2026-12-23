import { expect, test } from '@playwright/test'
import { createRoom, expectNoSideScroll, playUntilPodium, playUntilPodiumOnTheEngineTable, recordIntents, signInAsGuest, winners } from './fixtures'

// The 21's first wave on the real stack, desktop and phone: a room choosing only the six new cards deals
// them in rounds 2, 5 and 8, and plays to the podium with bots, my own cards played on my turn. What each
// card asks and does on the phone's engine table is in blackjack-chaos-hand.spec.ts.

const SIX = ['Rodada de gala', 'Regra dos cinco', 'Bandeira branca', 'Divisão livre', 'Carta virada', 'Curinga']

test('a 21 room choosing only the six new cards plays to the podium with bots, my cards played on my turn, with no console error', async ({ page }, testInfo) => {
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
  // the server took a card of mine
  expect(intents).toContain('play_card')
  if (phone) await expectNoSideScroll(page)
  expect((await winners(page)).length).toBeGreaterThan(0)
  await expect(page.getByText('✓ Partida verificada')).toBeVisible()
  expect(errors).toEqual([])
})
