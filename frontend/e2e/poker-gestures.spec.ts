import { expect, test, type Page } from '@playwright/test'
import { createRoom, signInAsGuest } from './fixtures'

// The poker table is one WebGL canvas: it runs on this machine's GPU (PW_GPU=1).
test.skip(!process.env.PW_GPU, 'the poker table draws on the GPU: PW_GPU=1')

type Point = { x: number; y: number }

/** A drag on the page, the mouse on the desktop and a finger (touch events) on the phone, toward `to`
 * in small steps; `until` stops it early, once it holds (the size under my finger, say). */
async function drag(page: Page, phone: boolean, from: Point, to: Point, until?: () => Promise<boolean>): Promise<void> {
  const steps = 24
  const at = (i: number): Point => ({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps })
  const cdp = phone ? await page.context().newCDPSession(page) : null
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: Point) =>
    cdp!.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] })
  if (cdp) await touch('touchStart', from)
  else { await page.mouse.move(from.x, from.y); await page.mouse.down() }
  for (let i = 1; i <= steps; i++) {
    if (cdp) await touch('touchMove', at(i))
    else await page.mouse.move(at(i).x, at(i).y)
    if (until && await until()) break
  }
  if (cdp) { await touch('touchEnd'); await cdp.detach() }
  else await page.mouse.up()
}

/** Two quick taps (a click each on the desktop, two touches on the phone). */
async function doubleTap(page: Page, phone: boolean, at: Point): Promise<void> {
  if (!phone) { await page.mouse.click(at.x, at.y); await page.mouse.click(at.x, at.y); return }
  const cdp = await page.context().newCDPSession(page)
  for (let i = 0; i < 2; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await cdp.detach()
}

const centre = (b: { x: number; y: number; width: number; height: number }): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

test('I raise by dragging my chips and fold by throwing my cards', async ({ page }, testInfo) => {
  test.setTimeout(600_000)
  const phone = testInfo.project.name === 'phone'
  // what this page sends to the server
  const intents: string[] = []
  page.on('websocket', (socket) => socket.on('framesent', ({ payload }) => {
    try {
      const frame = JSON.parse(typeof payload === 'string' ? payload : payload.toString()) as { type?: string; action?: { kind: string } }
      if (frame.type === 'intent' && frame.action) intents.push(frame.action.kind)
    } catch { /* not JSON */ }
  }))
  await signInAsGuest(page)
  await createRoom(page, { game: 'Poker', seats: 3, mode: 'Desligadas' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Mesa de poker' })).toBeVisible()

  const plates = page.getByRole('group', { name: 'Suas ações' })
  const fold = plates.getByRole('button', { name: 'Desistir', exact: true })
  const pay = plates.getByRole('button', { name: /^Pagar [\d.]+$/ })
  const check = plates.getByRole('button', { name: 'Passar', exact: true })
  const raise = plates.getByRole('button', { name: /^(Aumentar para|Apostar|All-in) [\d.]+$/ })
  const viewport = page.viewportSize()!
  let raised = false, folded = false

  for (let turn = 0; turn < 40 && !(raised && folded); turn++) {
    await expect(fold).toBeEnabled({ timeout: 90_000 })
    const sentBefore = intents.length
    if (!raised && await raise.isVisible()) {
      // my chips are my balance: dragged up onto the felt, the size shows under my finger; let go as soon
      // as it does, near the smallest raise (all the way up is all in, and losing it would end my match)
      const from = centre((await page.locator('.pk-bal').boundingBox())!)
      const to = { x: from.x, y: from.y - viewport.height * 0.3 }
      const sized = page.getByTestId('drag-label').filter({ hasText: /^(Aumentar para|Apostar) / })
      await drag(page, phone, from, to, () => sized.isVisible())
      await expect.poll(() => intents.slice(sentBefore)).toEqual(expect.arrayContaining([expect.stringMatching(/^(raise|all_in)$/)]))
      raised = true
    } else if (raised && !folded && await pay.isVisible()) {
      // my cards thrown up to the middle (pressed on my left card: the middle of my hand is the gap between them)
      const box = (await page.getByTestId('key-target-hand').boundingBox())!
      const hand = { x: box.x + box.width * 0.2, y: box.y + box.height / 2 }
      await drag(page, phone, hand, { x: hand.x, y: hand.y - viewport.height * 0.28 })
      await expect.poll(() => intents.slice(sentBefore)).toContain('fold')
      folded = true
    } else if (await check.isVisible()) {
      // nothing to pay: two taps on the felt, away from my cards
      await doubleTap(page, phone, { x: viewport.width / 2, y: viewport.height * 0.38 })
      await expect.poll(() => intents.slice(sentBefore)).toContain('check')
    } else {
      await pay.click()
    }
    await expect(fold).toBeDisabled({ timeout: 15_000 }).catch(() => {}) // the turn leaves me (or the hand ends)
  }
  expect([raised, folded]).toEqual([true, true])
  await expect(page.getByRole('alert')).toHaveCount(0)
})
