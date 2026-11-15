// Captures of the 21 table's dev page (/dev/blackjack) in headless Chrome on this machine's GPU, at a
// phone's sizes (touch, device scale 3).
//   node scripts/blackjack-shots.mjs <out dir> [base url] [mockup url]
// Each shot is "<scenario>[:<view index>]" (the page's default view when the index is left out), placed
// at rest; or a moment of the staging: "<scenario>:<from>><to>@<ms>" places view <from>, stages the views
// up to <to> and shoots <ms> after the last one is applied, and "<scenario>:<from>><to>#<beat>+<ms>"
// shoots <ms> after the staging's first <beat> (a step of the scene's trace: peek, hole, dial, reprint...).
//   SHOTS="two_seats hit_stand_win:5>6#peek+400"   (the default list is below)
//   SIZES="390x633 390x844 412x915"   (the plan's reference sizes; 390 x 633 is the owner's own browser)
// Writes <scenario>[-<index>][-<moment>]-<size>.png. With a mockup url (the `21-motor` folder served over
// http) it also writes mockup-<scene>-<ms>-<size>.png for each "<scene>@<ms>" of MOCK (default: the deal),
// the mockup's own scene at the same size, to set beside them. Prints the pages' errors, if any.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const [dir, base = 'http://localhost:5173', mockup] = process.argv.slice(2)
if (!dir) { console.error('usage: blackjack-shots.mjs <out dir> [base url] [mockup url]'); process.exit(2) }
const SHOTS = (process.env.SHOTS ?? 'two_seats four_seats hit_stand_win').split(/\s+/).filter(Boolean)
const SIZES = (process.env.SIZES ?? '390x633 390x844 412x915').split(/\s+/).map((s) => s.split('x').map(Number))
const MOCK = (process.env.MOCK ?? 'deal@9000').split(/\s+/).filter(Boolean)
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=vulkan', '--ignore-gpu-blocklist'] })
const errors = []
for (const [width, height] of SIZES) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, locale: 'pt-BR' })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  for (const shot of SHOTS) {
    const m = shot.match(/^([a-z0-9_]+)(?::(-?\d+))?(?:>(\d+)(?:@(\d+)|#([a-zA-Z]+)\+(\d+)))?$/)
    if (!m) { errors.push(`bad shot ${shot}`); continue }
    const [, scenario, view, to, ms, beat, after] = m
    await page.goto(`${base}/dev/blackjack?s=${scenario}${view === undefined ? '' : `&v=${view}`}${to ? '&hud=0' : ''}`)
    await page.waitForFunction(() => window.__bjReady === true, null, { timeout: 30000 })
    await page.waitForTimeout(500)
    let moment = ''
    if (to) {
      await page.evaluate((i) => { void window.__bjPlay(i) }, Number(to))
      if (beat) {
        await page.waitForFunction((b) => window.__bjBeats().includes(b), beat, { timeout: 180000 })
        await page.waitForTimeout(Number(after))
        moment = `-${to}-${beat}${after}`
      } else {
        await page.waitForFunction((i) => document.title.includes(` ${i + 1}/`), Number(to), { timeout: 30000 })
        await page.waitForTimeout(Number(ms))
        moment = `-${to}-${ms}ms`
      }
    } else await page.waitForTimeout(500)
    await page.screenshot({ path: join(dir, `${scenario}${view === undefined ? '' : `-${view.replace('-', 'm')}`}${moment}-${width}x${height}.png`) })
  }
  if (mockup) {
    for (const mk of MOCK) {
      const [scene, wait = '3000'] = mk.split('@')
      await page.goto(`${mockup}/index.html?scene=${scene}`)
      await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 30000 })
      await page.waitForTimeout(Number(wait))
      await page.screenshot({ path: join(dir, `mockup-${scene}-${wait}-${width}x${height}.png`) })
    }
  }
  await page.close()
}
await browser.close()
console.log('errors:', JSON.stringify(errors.slice(0, 5)))
