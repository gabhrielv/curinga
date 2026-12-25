import { expect, test, type Page } from '@playwright/test'
import { expectNoSideScroll } from './fixtures'

// The pause of a run's fight on the 21's tables (DESIGN.md §13), on the views a server really sent. Those pages
// exist only on the dev server: E2E_BASE_URL=http://localhost:5173. The run played from its own page is run.spec.ts.
test.skip(!process.env.E2E_BASE_URL, 'the /dev pages are not in a build: E2E_BASE_URL=http://localhost:5173')
test.setTimeout(60_000)

const TABLES = [{ name: 'the flat table', query: '&dom=1' }, { name: 'the engine table', query: '' }] as const

/** The page sends to the console what it would send to the server. */
function intents(page: Page): string[] {
  const sent: string[] = []
  page.on('console', async (message) => {
    const [what, action] = message.args()
    if ((await what?.jsonValue()) === 'intent') sent.push(JSON.stringify(await action!.jsonValue()))
  })
  return sent
}

for (const { name, query } of TABLES) {
  test.describe(name, () => {
    test.skip(({ isMobile }) => !query && (!process.env.PW_GPU || !isMobile), 'the engine table is the phone\'s, on the GPU: PW_GPU=1')
    const seal = (page: Page) => page.getByRole('button', { name: 'Pausar e ver a conta' })
    const slip = (page: Page) => page.getByRole('dialog', { name: 'Você deve à Casa' })
    const fight = async (page: Page, scenario: string, view: number) => {
      await page.goto(`/dev/blackjack?s=${scenario}&v=${view}&table=1${query}`)
      await page.waitForFunction(() => (window as { __bjReady?: boolean }).__bjReady === true)
    }

    test('asks for a card from the pause, keeps one of the two, and the step takes debt off', async ({ page }) => {
      const sent = intents(page)
      await fight(page, 'duel', 2)
      await expect(page.locator('.house-strip')).toHaveCount(0) // it said what I owe, and left
      await seal(page).click()
      await expect(slip(page).getByTestId('sum')).toHaveText('12.000')
      await slip(page).getByRole('button', { name: 'Pedir carta 1.000' }).click()
      await expect(slip(page).getByTestId('sum')).toContainText('13.000')
      const offer = page.getByRole('region', { name: 'A casa oferece' })
      await expect(offer).toBeVisible()
      await expect(slip(page)).toHaveCount(0)
      await offer.getByRole('button', { name: 'Ficar com Bandeira branca' }).click()
      await expect(offer).toHaveCount(0)
      await page.getByRole('button', { name: 'Parar', exact: true }).click()
      expect(sent).toEqual(['{"kind":"ask_card","pay":"debt"}', '{"kind":"take_card","index":1}', '{"kind":"stand"}'])
      await page.keyboard.press('ArrowRight') // the rival stands: the round is mine
      await expect(page.getByRole('status', { name: 'A sua conta' })).toHaveText('Passo 1 de 10. Você deve 12.000.')
      await expect(page.locator('.house-strip')).toBeVisible()
      await expect(page.locator('.house-strip')).toHaveCount(0)
    })

    test('every sheet opens from the slip and comes back to it, by touch and by Escape, inside the window', async ({ page }) => {
      await fight(page, 'duel', 2)
      await seal(page).click()
      for (const [line, title] of [['Meus acordos', 'Meus acordos'], ['Cartas da casa', 'Cartas da casa'], ['Esta luta', 'Elite de 21'], ['Opções', 'Opções']] as const) {
        await slip(page).getByRole('button', { name: line }).click()
        const sheet = page.getByRole('dialog', { name: title })
        await expect(sheet).toBeVisible()
        await expect(async () => { // once it has landed
          const box = (await sheet.boundingBox())!, window = page.viewportSize()!
          expect(box.x).toBeGreaterThanOrEqual(0)
          expect(box.y).toBeGreaterThanOrEqual(-4)
          expect(box.x + box.width).toBeLessThanOrEqual(window.width)
          expect(box.y + box.height).toBeLessThanOrEqual(window.height + 4)
        }).toPass({ timeout: 5000 })
        if (line === 'Opções') await page.keyboard.press('Escape')
        else await sheet.getByRole('button', { name: 'Voltar' }).click()
        await expect(sheet).toHaveCount(0)
      }
      await expectNoSideScroll(page)
      expect(await page.locator('.desk').evaluate((desk) => [desk.scrollTop, desk.scrollLeft])).toEqual([0, 0])
      await page.keyboard.press('Escape')
      await expect(slip(page)).toHaveCount(0)
      await expect(seal(page)).toBeFocused()
    })

    test('an offer left open is there when I come back, and none of its words is cut', async ({ page }) => {
      await fight(page, 'duel_three', 4)
      const offer = page.getByRole('region', { name: 'A casa oferece' })
      await expect(offer).toBeVisible()
      const keep = offer.getByRole('button', { name: /^Ficar com/ })
      await expect(keep).toHaveCount(3)
      for (const part of [offer.getByRole('heading', { name: 'A casa oferece' }), keep.first(), offer.getByRole('button', { name: 'Trocar as cartas' })]) {
        await expect(part).toBeInViewport({ ratio: 1 })
      }
    })
  })
}
