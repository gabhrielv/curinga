// The gate of a change to the engine kit: the poker table must draw the same frames after it.
// It captures /dev/poker with a frozen clock (?t=2: one frame, no loop) once the fonts are in, in
// headless Chrome on this machine's GPU, for four scenarios (one with the chaos cards' faces) at 1440 x 900 and at 390 x 844 (phone).
//   node scripts/kit-pixel-diff.mjs --save  [dir] [base url]   writes the baseline (run it on the code before the change)
//   node scripts/kit-pixel-diff.mjs --check [dir] [base url]   captures again and compares with the baseline
// The check fails when more than 0.1% of a frame's pixels are off by more than 2 levels in a channel.
// --exact (after the dir and url, or alone) fails on any pixel that differs at all: the frozen frame is the same
// byte for byte from run to run, and a small object (a chaos card's face) is far less than 0.1% of a frame.
// The frames stay out of the repo: the default dir is the system's temp folder; pass the scratchpad.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const exact = process.argv.includes('--exact')
const [mode, dir = join(tmpdir(), 'kit-pixel-diff'), base = 'http://localhost:5173'] = process.argv.slice(2).filter((a) => a !== '--exact')
if (mode !== '--save' && mode !== '--check') { console.error('usage: kit-pixel-diff.mjs --save|--check [dir] [base url]'); process.exit(2) }
const SCENARIOS = ['six_seats', 'showdown_flush', 'match_won', 'chaos_hands']
const SIZES = [{ name: 'desktop', width: 1440, height: 900, phone: false }, { name: 'phone', width: 390, height: 844, phone: true }]
const LEVELS = 2, SHARE = 0.001
mkdirSync(dir, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=vulkan', '--ignore-gpu-blocklist'] })
const errors = []
let failed = false
for (const size of SIZES) {
  const page = await browser.newPage({ viewport: { width: size.width, height: size.height }, ...(size.phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) })
  page.on('pageerror', (e) => errors.push(e.message))
  for (const scenario of SCENARIOS) {
    await page.goto(`${base}/dev/poker?s=${scenario}&t=2${size.phone ? '&phone=1' : ''}`)
    await page.evaluate(() => document.fonts.ready)
    await page.waitForFunction(() => window.__pokerFrozen === true, null, { timeout: 30000 })
    const shot = await page.screenshot({ type: 'png' })
    const name = `${scenario}-${size.name}`
    const file = join(dir, `${name}.png`)
    if (mode === '--save') {
      let same = null
      try { same = Buffer.compare(readFileSync(file), shot) === 0 } catch { /* the first capture */ }
      writeFileSync(file, shot)
      console.log(`${name}: saved${same === null ? '' : same ? ' (identical to the one before)' : ' (DIFFERENT from the one before)'}`)
      continue
    }
    writeFileSync(join(dir, `${name}.now.png`), shot)
    // decoded and compared in the page: no image library in the repo for this
    const r = await page.evaluate(async ([a, b, levels]) => {
      const pixels = async (b64) => {
        const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
        const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d')
        x.drawImage(bmp, 0, 0)
        return x.getImageData(0, 0, bmp.width, bmp.height)
      }
      const A = await pixels(a), B = await pixels(b)
      if (A.width !== B.width || A.height !== B.height) return { off: -1, total: 0, max: 0 }
      let off = 0, max = 0
      for (let i = 0; i < A.data.length; i += 4) {
        const d = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2]))
        if (d > max) max = d
        if (d > levels) off++
      }
      return { off, total: A.data.length / 4, max }
    }, [readFileSync(file).toString('base64'), shot.toString('base64'), LEVELS])
    const ok = r.off >= 0 && (exact ? r.max === 0 : r.off <= r.total * SHARE)
    if (!ok) failed = true
    console.log(`${name}: ${ok ? 'ok' : 'FAIL'}  ${r.off < 0 ? 'the sizes differ' : `${r.off} of ${r.total} px off by more than ${LEVELS} (${(100 * r.off / r.total).toFixed(4)}%), the largest difference ${r.max}`}`)
  }
  await page.close()
}
await browser.close()
if (errors.length) { console.log('page errors:', JSON.stringify(errors.slice(0, 5))); failed = true }
process.exit(failed ? 1 : 0)
