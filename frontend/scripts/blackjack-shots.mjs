// Captures of the 21 table's dev page (/dev/blackjack) in headless Chrome on this machine's GPU, at the
// plan's reference sizes (a phone: touch, device scale 3): 390 x 633 (the owner's browser), 390 x 844, 412 x 915.
//   node scripts/blackjack-shots.mjs <out dir> [base url] [mockup url]
// Writes table-<size>.png, burn-<size>.png with the felt's print caught while it burns into an event's rule
// (?mix=0.6) and mint-<size>.png with that rule printed (?mix=1).
// With a mockup url (the `21-motor` folder served over http) it also writes mockup-deal-<size>.png, the
// mockup's `deal` scene at the same size, to set beside them. Prints the pages' errors, if any.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const [dir, base = 'http://localhost:5173', mockup] = process.argv.slice(2)
if (!dir) { console.error('usage: blackjack-shots.mjs <out dir> [base url] [mockup url]'); process.exit(2) }
const SIZES = [[390, 633], [390, 844], [412, 915]]
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=vulkan', '--ignore-gpu-blocklist'] })
const errors = []
for (const [width, height] of SIZES) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`) })
  for (const [name, query] of [['table', ''], ['burn', '?mix=0.6'], ['mint', '?mix=1']]) {
    await page.goto(`${base}/dev/blackjack${query}`)
    await page.waitForFunction(() => window.__bjReady === true, null, { timeout: 30000 })
    await page.waitForTimeout(500)
    await page.screenshot({ path: join(dir, `${name}-${width}x${height}.png`) })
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
