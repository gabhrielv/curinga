import { defineConfig, devices } from '@playwright/test'

// PW_CHANNEL=chrome uses the installed Google Chrome when the bundled browser cannot be downloaded.
const channel = process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}
// PW_GPU=1 draws WebGL on the machine's GPU (the chess table in 3D; Linux with Vulkan, as these flags
// ask). Without it headless Chrome draws on the CPU, and the chess table takes its flat board.
const gpu = process.env.PW_GPU ? { launchOptions: { args: ['--enable-gpu', '--use-angle=vulkan'] } } : {}

export default defineConfig({
  testDir: './e2e',
  timeout: 360_000, // a full 10-round match with two humans and a bot
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1, // one stack, one database: matches stay readable in the logs
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'https://localhost',
    ignoreHTTPSErrors: true, // Caddy's local CA
    trace: 'retain-on-failure',
    locale: 'pt-BR',
    ...channel,
    ...gpu,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, ...channel, ...gpu } },
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 360, height: 740 }, ...channel, ...gpu } },
  ],
})
