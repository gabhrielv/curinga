import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { createRoom, GONE, signInAsGuest } from './fixtures'

const REPO = fileURLToPath(new URL('../..', import.meta.url))

// Spec §18.10: the API container restarts mid-match and the match goes on from the same point,
// rebuilt from the event log. Needs Docker access to the compose stack: E2E_RESTART=1.
test('a match survives a restart of the API container', async ({ page }, testInfo) => {
  test.skip(process.env.E2E_RESTART !== '1', 'set E2E_RESTART=1 to restart the compose api service')
  test.skip(testInfo.project.name !== 'desktop', 'one restart is enough')

  const me = await signInAsGuest(page)
  await createRoom(page, { seats: 2, mode: 'Desligadas' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await page.getByRole('button', { name: /^Apostar \d+$/ }).click()
  const seat = page.getByRole('region', { name: me, exact: true })
  await expect(seat).toContainText(/Aposta|Parar|\d+\*? · 10/) // the bet is on the table (a soft total reads "17*")
  const round = (await page.getByText(/^Rodada \d+\/10$/).textContent())!
  const chips = (await seat.getByText(/fichas$/).textContent())!

  execFileSync('docker', ['compose', 'restart', 'api'], { cwd: REPO, stdio: 'ignore' })

  // The socket reconnects on its own; the rebuilt match shows the same round and chips.
  await expect(page.getByText(round, { exact: true })).toBeVisible({ timeout: 60_000 })
  await expect(seat.getByText(chips, { exact: true })).toBeVisible()
  // And it keeps going: play on until a later round starts. A reconnection that outlasts the grace
  // hands my seat to a bot, which may play on to the podium first: that match went on too.
  const now = Number(round.match(/Rodada (\d+)/)![1])
  const wentOn = async () => {
    if (await page.getByRole('heading', { name: 'Pódio' }).isVisible().catch(() => false)) return true
    const text = await page.getByText(/^Rodada \d+\/10$/).textContent({ timeout: 1_000 }).catch(() => null)
    return text !== null && Number(text.match(/Rodada (\d+)/)![1]) > now
  }
  for (let i = 0; i < 80 && !(await wentOn()); i++) {
    const bet = page.getByRole('button', { name: /^Apostar \d+$/ })
    const stand = page.getByRole('button', { name: 'Parar', exact: true })
    if (await bet.isVisible().catch(() => false)) await bet.click(GONE).catch(() => {})
    else if (await stand.isVisible().catch(() => false)) await stand.click(GONE).catch(() => {})
    await page.waitForTimeout(500)
  }
  await expect.poll(wentOn, { timeout: 20_000 }).toBe(true)
})
