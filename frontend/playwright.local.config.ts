import { defineConfig, devices } from '@playwright/test'

// The game with no server, over its built files (npm run build:local first), served as GitHub Pages does. Made for the phone alone.
// iphone: WebKit, the engine of every browser on an iPhone. Both draw the flat tables, as the main E2E does.
export default defineConfig({
  testDir: './e2e/local',
  timeout: 240_000, // a whole fight, dealt at the pace of the table
  expect: { timeout: 20_000 },
  workers: process.env.CI ? 1 : 2,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  webServer: { command: 'node e2e/local/pages-server.mjs', port: 5190, reuseExistingServer: !process.env.CI },
  use: { baseURL: 'http://localhost:5190/curinga/', trace: 'retain-on-failure', locale: 'pt-BR' },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 360, height: 740 }, ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) } },
    { name: 'iphone', use: { ...devices['iPhone 13'] } },
  ],
})
