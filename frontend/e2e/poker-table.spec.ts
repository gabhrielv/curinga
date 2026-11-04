import { expect, test, type Page } from '@playwright/test'
import { createRoom, expectNoSideScroll, signInAsGuest } from './fixtures'

// The poker table is one WebGL canvas: it runs on this machine's GPU (PW_GPU=1). Without it the
// browser has no WebGL here and the table says so (there is no flat table, spec F2 §12).
test.skip(!process.env.PW_GPU, 'the poker table draws on the GPU: PW_GPU=1')

/** A poker room against bots, started, with the table drawn. */
async function sitAtTable(page: Page, seats = 6): Promise<void> {
  await signInAsGuest(page)
  await createRoom(page, { game: 'Poker', seats, mode: 'Aleatórias' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Mesa de poker' })).toBeVisible()
  await expect(page.getByText('Preparando a mesa…')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
}

const plates = (page: Page) => page.getByRole('group', { name: 'Suas ações' })
const box = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!
const scrolls = (page: Page) => page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }))

/** How green the screen is at these points (fractions of the canvas): the felt under the lamp. */
async function feltGreen(page: Page, points: [number, number][]): Promise<number> {
  const shot = (await page.locator('.poker-table canvas').screenshot()).toString('base64')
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

test('the desktop table fills the screen with its plates on it and nothing to scroll', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the desktop table')
  await sitAtTable(page)
  for (const [width, height] of [[1280, 720], [1440, 900], [1920, 1080]] as const) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(400)
    expect(await box(page, '.poker-table canvas')).toEqual({ x: 0, y: 0, width, height })
    const bar = (await plates(page).boundingBox())!
    expect(bar.y + bar.height).toBeLessThanOrEqual(height)
    expect(bar.y).toBeGreaterThan(height * 0.75) // the plates stand at the foot of the table
    const cartouche = (await page.getByRole('status', { name: 'Caos' }).boundingBox())!
    expect(cartouche.y).toBeGreaterThanOrEqual(0)
    expect(cartouche.y + cartouche.height).toBeLessThan(height * 0.2)
    const s = await scrolls(page)
    expect(s.w).toBeLessThanOrEqual(width)
    expect(s.h).toBeLessThanOrEqual(height)
  }
})

test('the phone table runs edge to edge, my cards and plates on screen, no side scroll', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'the phone table')
  await sitAtTable(page)
  for (const [width, height] of [[360, 740], [390, 844], [412, 915]] as const) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(400)
    expect(await box(page, '.poker-table canvas')).toEqual({ x: 0, y: 0, width, height })
    const bar = (await plates(page).boundingBox())!
    expect(bar.x).toBeGreaterThanOrEqual(0)
    expect(bar.x + bar.width).toBeLessThanOrEqual(width)
    expect(bar.y + bar.height).toBeLessThanOrEqual(height)
    const me = await box(page, '.pk-me')
    expect(me.x).toBeGreaterThanOrEqual(0)
    expect(me.y + me.height).toBeLessThanOrEqual(bar.y)
    // my two cards stand at the bottom of the felt, right of my balance and above the plates
    expect(await feltGreen(page, [[0.5, 0.45], [0.3, 0.5], [0.7, 0.5]])).toBeGreaterThanOrEqual(2 / 3)
    await expectNoSideScroll(page)
  }
})

test('the table draws again after the browser drops its WebGL context', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'once is enough')
  await sitAtTable(page, 2)
  const felt: [number, number][] = [[0.5, 0.5], [0.35, 0.55], [0.65, 0.55], [0.5, 0.42]]
  expect(await feltGreen(page, felt)).toBeGreaterThanOrEqual(0.75)
  await page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>('.poker-table canvas')!.getContext('webgl2')!
    const lose = gl.getExtension('WEBGL_lose_context')!
    ;(window as unknown as { __lose: WEBGL_lose_context }).__lose = lose
    lose.loseContext()
  })
  await page.waitForTimeout(500)
  await page.evaluate(() => (window as unknown as { __lose: WEBGL_lose_context }).__lose.restoreContext())
  await expect.poll(() => feltGreen(page, felt), { timeout: 10_000 }).toBeGreaterThanOrEqual(0.75)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('after a reconnection mid-hand the table shows the current hand and my bar works', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'once is enough')
  await sitAtTable(page, 3)
  const fold = plates(page).getByRole('button', { name: 'Desistir', exact: true })
  await expect(fold).toBeEnabled({ timeout: 30_000 })
  // the page goes away mid-hand and comes back: the room reconnects and the table opens on the current hand
  await page.reload()
  await expect(page.getByRole('region', { name: 'Mesa de poker' })).toBeVisible()
  await expect(page.getByText(/^Mão \d+ de 30$/)).toBeVisible()
  const act = plates(page).getByRole('button', { name: /^(Passar|Pagar [\d.]+)$/ })
  await expect(act).toBeEnabled({ timeout: 30_000 })
  const said = page.locator('.poker-table [aria-live]')
  await act.click()
  // my action reaches the server and the table tells it: the turn leaves me
  await expect(fold).toBeDisabled({ timeout: 10_000 })
  await expect(said).not.toHaveText('')
})
