// dist-local as GitHub Pages serves it: in the site's folder, files alone, and 404.html (with a 404) for
// any other address.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'

const DIST = join(import.meta.dirname, '..', '..', 'dist-local')
const BASE = '/curinga/'
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.txt': 'text/plain',
}

createServer((request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost')
  const answer = (status, name) => {
    const type = TYPES[extname(name)] ?? 'application/octet-stream'
    response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'max-age=600' }).end(readFileSync(join(DIST, name)))
  }
  if (!pathname.startsWith(BASE)) return response.writeHead(404).end()
  const name = normalize(decodeURIComponent(pathname.slice(BASE.length))) // no .. gets out: URL took them away
  // a file that a new version took away, once: the test names it in a cookie
  const missing = /missing=([\w-]+)/.exec(request.headers.cookie ?? '')?.[1]
  if (missing && name.startsWith(`assets/${missing}-`)) {
    return response.writeHead(404, { 'Cache-Control': 'no-store', 'Set-Cookie': 'missing=; Max-Age=0; Path=/' }).end()
  }
  const file = name === '.' ? 'index.html' : name
  const found = existsSync(join(DIST, file)) ? statSync(join(DIST, file)) : null
  // the run's own address is one: its pictures are in run/
  if (found?.isDirectory() && !pathname.endsWith('/')) return response.writeHead(301, { Location: `${pathname}/` }).end()
  return found?.isFile() ? answer(200, file) : answer(404, '404.html')
}).listen(5190)
