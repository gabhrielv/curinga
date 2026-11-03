// Frames of the poker table's dev page (/dev/poker) in headless Chrome on this machine's GPU:
//   node scripts/poker-shots.mjs "<query>" <path prefix> <frames> <ms between> [base url]
// e.g. node scripts/poker-shots.mjs "s=all_in_runout&play=1" /tmp/run 16 500 http://localhost:5173
// Prints the page's errors, if any.
import { chromium } from '@playwright/test'
const [query, prefix, n, every] = process.argv.slice(2)
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=vulkan', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
await p.goto(`${process.argv[6] ?? 'http://localhost:5173'}/dev/poker?${query}`)
await p.waitForTimeout(2500)
for (let i = 0; i < Number(n); i++) { await p.screenshot({ path: `${prefix}${String(i).padStart(2, '0')}.png` }); await p.waitForTimeout(Number(every)) }
console.log('errors:', JSON.stringify(errors.slice(0, 5)))
await b.close()
