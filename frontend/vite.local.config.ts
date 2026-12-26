import { fileURLToPath } from 'node:url'
import { mergeConfig } from 'vite'
import { fetchStockfish } from './scripts/fetch-stockfish.mjs'
import { localAssets } from './scripts/local-assets.mjs'
import base from './vite.config.ts'

/** The game with no server (spec 2026-12-25): it runs whole in the browser. */
export default mergeConfig(base, {
  plugins: [localAssets(fileURLToPath(new URL('../backend', import.meta.url)), await fetchStockfish())],
  define: { 'import.meta.env.VITE_LOCAL': '"1"' },
  base: '/curinga/', // GitHub Pages serves it at <user>.github.io/curinga
  worker: { format: 'es' },
  build: { outDir: 'dist-local' },
})
