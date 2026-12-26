// What the game in the browser downloads besides the page (spec 2026-12-25 §4): Python itself and
// ours. Each is served under a name that changes with what is in it, so a page never mixes two versions.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { packPython } from './pack-python.mjs'

const PYODIDE = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']
const TYPES = { mjs: 'text/javascript', wasm: 'application/wasm', zip: 'application/zip', json: 'application/json' }

/** A Vite plugin, for the build with no server alone. */
export function localAssets(backend) {
  const pyodide = dirname(createRequire(import.meta.url).resolve('pyodide/package.json'))
  const { version } = JSON.parse(readFileSync(join(pyodide, 'package.json'), 'utf8'))
  const folder = `local/pyodide-${version}/`
  const app = Buffer.from(JSON.stringify(packPython(backend)))
  const files = new Map(PYODIDE.map((name) => [folder + name, readFileSync(join(pyodide, name))]))
  const appFile = `local/app-${createHash('sha256').update(app).digest('hex').slice(0, 12)}.json`
  files.set(appFile, app)
  // what is fetched, and so counted as it comes: the browser loads the scripts by itself
  const bytes = [...files].reduce((sum, [name, file]) => (name.endsWith('.mjs') ? sum : sum + file.length), 0)

  return {
    name: 'curinga-local-assets',
    config: () => ({
      define: { 'import.meta.env.LOCAL_FILES': JSON.stringify({ pyodide: folder, app: appFile, bytes }) },
    }),
    generateBundle() {
      for (const [fileName, source] of files) this.emitFile({ type: 'asset', fileName, source })
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const name = (request.url ?? '').split('?')[0].slice(server.config.base.length)
        const file = files.get(name)
        if (!file) return next()
        response.setHeader('Content-Type', TYPES[name.split('.').at(-1)])
        response.end(file)
      })
    },
  }
}
