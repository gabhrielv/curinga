// Captures of the room's 21 engine table, its HUD over the canvas (/dev/blackjack?table=1), in headless
// Chrome on this machine's GPU at a phone's sizes (touch, device scale 3), beside the mockup's scenes.
//   node scripts/blackjack-hud-shots.mjs <out dir> [base url] [mockup url]
// Each shot is "<name>=<scenario>:<view>[+<step>...]", a step being tap:<key target id> (a tray chip, a
// chaos card...), press:<button name> or wait:<ms>:
//   SHOTS="pick=play_card_me:0+tap:chaos-1+wait:700"   (the default list is below: each bar mode, the fan,
//   the pick panel, the discard)
//   SIZES="390x633 390x844 412x915"   (390 x 633 is the owner's own browser)
//   MOCK="bet@4000 C-hand@2500"       (the mockup's scenes, "<scene>@<ms>")
// Writes hud-<name>-<size>.png and mockup-<scene>-<ms>-<size>.png. Prints the pages' errors, if any.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const [dir, base = 'http://localhost:5173', mockup] = process.argv.slice(2)
if (!dir) { console.error('usage: blackjack-hud-shots.mjs <out dir> [base url] [mockup url]'); process.exit(2) }
const DEFAULT = [
  'bet=hit_stand_win:13',
  'bet-chips=hit_stand_win:13+tap:tray-500+tap:tray-100+tap:tray-25+wait:900',
  'play=split_both_win:8',
  'insure=insurance_on_bust:9',
  'wait=hit_stand_win:10',
  'fan=play_card_me:0',
  'pick=play_card_me:0+tap:chaos-1+wait:800',
  'discard=draft_won_fourth_card:24+tap:chaos-0+wait:800',
]
const SHOTS = (process.env.SHOTS ?? DEFAULT.join(' ')).split(/\s+/).filter(Boolean)
const SIZES = (process.env.SIZES ?? '390x633 390x844 412x915').split(/\s+/).map((s) => s.split('x').map(Number))
const MOCK = (process.env.MOCK ?? 'bet@4000 hit@6000 C-insureUse@7000 other@5000 C-hand@2500 C-discard@3500').split(/\s+/).filter(Boolean)
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=vulkan', '--ignore-gpu-blocklist'] })
const errors = []
for (const [width, height] of SIZES) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, locale: 'pt-BR' })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  for (const shot of SHOTS) {
    const m = shot.match(/^([a-z0-9-]+)=([a-z0-9_]+):(-?\d+)((?:\+[a-z]+:[^+]+)*)$/)
    if (!m) { errors.push(`bad shot ${shot}`); continue }
    const [, name, scenario, view, rest] = m
    await page.goto(`${base}/dev/blackjack?table=1&s=${scenario}&v=${view}`)
    await page.waitForFunction(() => window.__bjReady === true, null, { timeout: 30000 })
    await page.waitForTimeout(700)
    for (const step of rest.split('+').filter(Boolean)) {
      const [kind, arg] = [step.slice(0, step.indexOf(':')), step.slice(step.indexOf(':') + 1)]
      if (kind === 'tap') await page.getByTestId(`key-target-${arg}`).click()
      else if (kind === 'press') await page.getByRole('button', { name: arg, exact: true }).click()
      else if (kind === 'wait') await page.waitForTimeout(Number(arg))
    }
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(dir, `hud-${name}-${width}x${height}.png`) })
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
console.log('errors:', JSON.stringify(errors.slice(0, 8)))
