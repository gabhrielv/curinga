// What the game in the browser downloads besides the page (spec 2026-12-25 §4): Python itself, ours
// and, for the chess alone, Stockfish. Each is served under a name that changes with what is in it, so a page never mixes two versions.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { VERSION } from './fetch-stockfish.mjs'
import { packPython } from './pack-python.mjs'

const PYODIDE = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']
const TYPES = { mjs: 'text/javascript', wasm: 'application/wasm', zip: 'application/zip', json: 'application/json', js: 'text/javascript', txt: 'text/plain; charset=utf-8' }
/** Its licence asks for these two things: a copy of itself, and where the source is. */
const NOTICE = `Stockfish.js ${VERSION}, under the GNU General Public License v3 (Copying.txt).
These files are unchanged. Their source: https://github.com/nmrugg/stockfish.js/tree/v${VERSION}
Stockfish: https://github.com/official-stockfish/Stockfish
`

/** What the server says in its header (Caddyfile), said by the page: GitHub Pages sends no header of ours. */
const POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"

/** A Vite plugin, for the build with no server alone. `stockfish`: its files (fetch-stockfish.mjs). */
export function localAssets(backend, stockfish) {
  const pyodide = dirname(createRequire(import.meta.url).resolve('pyodide/package.json'))
  const { version } = JSON.parse(readFileSync(join(pyodide, 'package.json'), 'utf8'))
  const folder = `local/pyodide-${version}/`
  const app = Buffer.from(JSON.stringify(packPython(backend)))
  const files = new Map(PYODIDE.map((name) => [folder + name, readFileSync(join(pyodide, name))]))
  const appFile = `local/app-${createHash('sha256').update(app).digest('hex').slice(0, 12)}.json`
  files.set(appFile, app)
  // what is fetched, and so counted as it comes: the browser loads the scripts by itself
  const bytes = [...files].reduce((sum, [name, file]) => (name.endsWith('.mjs') ? sum : sum + file.length), 0)

  const chess = `local/stockfish-${VERSION}/`
  for (const [name, file] of stockfish) files.set(chess + name, file)
  files.set(`${chess}README.txt`, Buffer.from(NOTICE))
  const engine = `${chess}${[...stockfish.keys()].find((name) => name.endsWith('.js'))}`

  return {
    name: 'curinga-local-assets',
    config: () => ({
      define: { 'import.meta.env.LOCAL_FILES': JSON.stringify({ pyodide: folder, app: appFile, bytes, stockfish: engine }) },
    }),
    transformIndexHtml: (_html, { server }) =>
      server ? [] : [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' }],
    generateBundle: {
      order: 'post', // the page is written by then
      handler(_options, bundle) {
        for (const [fileName, source] of files) this.emitFile({ type: 'asset', fileName, source })
        // GitHub Pages answers with it at an address that is no file: the page opens there all the same
        this.emitFile({ type: 'asset', fileName: '404.html', source: bundle['index.html'].source })
      },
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
