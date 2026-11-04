// Times the poker table's frames on the dev page (/dev/poker) in headless Chrome.
//   node scripts/poker-frame-time.mjs [--gpu] [--uncapped] [--size 1440x900] [--url http://localhost:5173] [--shot out.png] [--light] [--query s=side_pots&phone=1] [--dpr 3]
// --gpu draws on this machine's GPU (the flags PW_GPU uses); prints the median and 95th percentile
// frame times over 600 frames.
import { chromium } from '@playwright/test'

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback }
const gpu = process.argv.includes('--gpu')
const [w, h] = arg('--size', '1440x900').split('x').map(Number)
const base = arg('--url', 'http://localhost:5173')
const shot = arg('--shot', null)
const light = process.argv.includes('--light')
const frames = Number(arg('--frames', '600'))
const query = arg('--query', '')

const browser = await chromium.launch({
  channel: process.env.PW_CHANNEL || undefined,
  // --uncapped: no vsync, so a frame's own cost shows (not the display's 16.7 ms steps)
  args: [...(gpu ? ['--enable-gpu', '--use-angle=vulkan', '--ignore-gpu-blocklist'] : []), ...(process.argv.includes('--uncapped') ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [])],
})
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: Number(arg('--dpr', '1')) })
page.on('pageerror', (e) => console.error('page error:', e.message))
await page.goto(`${base}/dev/poker?bench=1${light ? '&light=1' : ''}${query ? `&${query}` : ''}`)
await page.waitForFunction((n) => (window.__pokerFrames?.length ?? 0) > n, frames, { timeout: 180_000 })
const times = await page.evaluate(() => window.__pokerFrames.slice(30))
const renderer = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2')
  const info = gl?.getExtension('WEBGL_debug_renderer_info')
  return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown'
})
if (shot) await page.screenshot({ path: shot })
const sorted = [...times].sort((a, b) => a - b)
const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
console.log(JSON.stringify({ size: `${w}x${h}`, gpu, light, renderer, frames: sorted.length, median: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2) }))
await browser.close()
