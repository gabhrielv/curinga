// Captures of the 21 table's dev page (/dev/blackjack) in headless Chrome on this machine's GPU, at a
// phone's sizes (touch, device scale 3).
//   node scripts/blackjack-shots.mjs <out dir> [base url] [mockup url]
// Each shot is "<scenario>[:<view index>]" (the page's default view when the index is left out):
//   SHOTS="two_seats four_seats hit_stand_win moving_19:-3"   (the default list is below)
//   SIZES="390x633 390x844 412x915"   (the plan's reference sizes; 390 x 633 is the owner's own browser)
// Writes <scenario>[-<index>]-<size>.png. With a mockup url (the `21-motor` folder served over http) it
// also writes mockup-deal-<size>.png, the mockup's `deal` scene at the same size, to set beside them.
// Prints the pages' errors, if any.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const [dir, base = 'http://localhost:5173', mockup] = process.argv.slice(2)
if (!dir) { console.error('usage: blackjack-shots.mjs <out dir> [base url] [mockup url]'); process.exit(2) }
const SHOTS = (process.env.SHOTS ?? 'two_seats four_seats hit_stand_win').split(/\s+/).filter(Boolean)
const SIZES = (process.env.SIZES ?? '390x633 390x844 412x915').split(/\s+/).map((s) => s.split('x').map(Number))
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=vulkan', '--ignore-gpu-blocklist'] })
const errors = []
for (const [width, height] of SIZES) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, locale: 'pt-BR' })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  for (const shot of SHOTS) {
    const [scenario, view] = shot.split(':')
    await page.goto(`${base}/dev/blackjack?s=${scenario}${view === undefined ? '' : `&v=${view}`}`)
    await page.waitForFunction(() => window.__bjReady === true, null, { timeout: 30000 })
    await page.waitForTimeout(500)
    await page.screenshot({ path: join(dir, `${scenario}${view === undefined ? '' : `-${view.replace('-', 'm')}`}-${width}x${height}.png`) })
  }
  if (mockup) {
    await page.goto(`${mockup}/index.html?scene=deal`)
    await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 30000 })
    await page.waitForTimeout(9000) // the deal, card by card, and the crupiê's peek
    await page.screenshot({ path: join(dir, `mockup-deal-${width}x${height}.png`) })
  }
  await page.close()
}
await browser.close()
console.log('errors:', JSON.stringify(errors.slice(0, 5)))
