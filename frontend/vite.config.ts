import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Never inline assets as data: URIs (fonts included): the CSP only allows 'self' sources.
  build: { assetsInlineLimit: 0 },
  // Said in full, so this build leaves src/local out. vite.local.config.ts turns it on.
  define: { 'import.meta.env.VITE_LOCAL': '""' },
  server: {
    proxy: {
      '/api': 'http://localhost:8000',
      '/ws': { target: 'ws://localhost:8000', ws: true },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.mjs'],
    // A staged poker hand is a long run of fake-timer steps; on a busy machine it outgrows the 5 s default.
    testTimeout: 15_000,
    // CSS is not processed in tests, except index.css: design/contrast.test.ts reads its tokens.
    css: { include: [/src\/index\.css/] },
  },
})
