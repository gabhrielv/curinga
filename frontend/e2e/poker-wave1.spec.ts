import { expect, test, type Page } from '@playwright/test'
import { routeMatch, signInAsGuest } from './fixtures'

// The wave 1 cards on the bar (plan 2026-12-03-poker-wave1-table, Task 6), in the real browser on the real
// table, against the engine's own views through a routed WebSocket (as poker-choices.spec.ts). The poker
// table runs on the GPU (PW_GPU=1).
test.skip(!process.env.PW_GPU, 'the poker table draws on the GPU: PW_GPU=1')

async function openTable(page: Page, scenario: string, from: number) {
  await signInAsGuest(page)
  const match = await routeMatch(page, scenario, { from })
  await page.goto(match.path)
  await expect(page.getByRole('region', { name: 'Mesa de poker' })).toBeVisible()
  await expect(page.getByText('Preparando a mesa…')).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Suas ações' }).getByRole('button', { name: 'Desistir' })).toBeEnabled()
  return match
}

test('my armed Mordaça goes with my call', async ({ page }, testInfo) => {
  const phone = testInfo.project.name === 'phone'
  const match = await openTable(page, 'gag_armable', 2) // A Rocha raised to 60; my turn, a Mordaça in my hand
  // a tap on the Mordaça arms it (its card on the felt on the phone, its plate on the desktop): no sheet opens
  if (phone) await page.getByTestId('key-target-chaos-0').click()
  else await page.getByRole('group', { name: 'Suas cartas de caos' }).getByRole('button', { name: 'Mordaça' }).click()
  await expect(page.getByRole('group', { name: 'Suas cartas de caos' }).getByRole('button', { name: 'Mordaça' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const call = page.getByRole('button', { name: 'Pagar 40 e travar' })
  await expect(call).toHaveClass(/armed/)
  await call.click()
  await expect.poll(() => match.sent).toEqual([{ kind: 'call', gag: 0 }])
})

test('under a Mordaça\'s cap Aumentar is locked', async ({ page }) => {
  const match = await openTable(page, 'gag_bot', 2) // A Rocha raised to 60 with a Mordaça; my turn under its cap
  const raise = page.getByRole('button', { name: 'Aumentar: travado pela Mordaça em 60' })
  await expect(raise).toBeDisabled()
  await expect(raise.locator('svg.lock')).toHaveCount(1)
  await expect(page.getByRole('slider')).toBeDisabled()
  await expect(page.getByRole('status', { name: 'Caos' })).toContainText('Teto 60: ninguém aumenta nesta rodada')
  // paying stays: the cap stops only the raises
  await page.getByRole('button', { name: 'Pagar 40' }).click()
  await expect.poll(() => match.sent).toEqual([{ kind: 'call' }])
})

test('my Troca asks which of my cards goes, and my card on the table takes the tap', async ({ page }, testInfo) => {
  const phone = testInfo.project.name === 'phone'
  const match = await openTable(page, 'swap_mine', 0) // before the flop, my turn: 7♠ 2♦ and a Troca
  if (phone) await page.getByTestId('key-target-chaos-0').click()
  else await page.getByRole('group', { name: 'Suas cartas de caos' }).getByRole('button', { name: 'Troca' }).click()
  await page.getByRole('dialog', { name: 'Troca' }).getByRole('button', { name: 'Jogar a carta' }).click()
  await expect(page.getByRole('dialog', { name: 'Escolha a carta que sai' })).toBeVisible()
  // the card the engine's next view no longer holds is the one that went
  const before = match.scenario.views[0]!.you!.hole, after = match.scenario.views[1]!.you!.hole
  const out = before.findIndex((c) => !after.includes(c))
  await page.getByTestId(`key-target-hole-${out}`).click()
  await expect.poll(() => match.sent).toEqual([{ kind: 'play_card', index: 0, card: before[out] }])
})

test('my Rede pays after a lost showdown: its pill turns solid mint with what came back', async ({ page }) => {
  await openTable(page, 'net_lost', 12) // the river, my turn: my Rede would give back 30
  const pill = page.getByTestId('net-pill')
  await expect(pill).toContainText('30')
  await expect(pill).not.toHaveClass(/paid/)
  await page.getByRole('button', { name: 'Passar', exact: true }).click()
  // the showdown: I lose, and before the pots are paid the net gives back half of what I put in
  await expect(pill).toHaveClass(/paid/)
  await expect(pill).toContainText('30')
  // my balance counts the 30 up and holds it while the table pays the pots
  const balance = page.getByLabel('Seu saldo')
  await expect(balance).toHaveText('970')
  // the next deal clears the pill; until then the balance never goes back (the next blind takes it to 950)
  const seen: string[] = []
  await expect.poll(async () => { seen.push((await balance.textContent()) ?? ''); return pill.count() }, { intervals: [100], timeout: 15_000 }).toBe(0)
  expect(seen).not.toContain('940')
})
