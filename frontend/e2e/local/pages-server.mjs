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

const read = (name) => readFileSync(join(DIST, name), 'utf8')
const ENTRY = /assets\/index-[\w-]+\.js/.exec(read('index.html'))[0]

createServer((request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost')
  const send = (status, name, body) =>
    response.writeHead(status, { 'Content-Type': TYPES[extname(name)] ?? 'application/octet-stream', 'Cache-Control': 'max-age=600' }).end(body)
  if (!pathname.startsWith(BASE)) return response.writeHead(404).end()
  const name = normalize(decodeURIComponent(pathname.slice(BASE.length))) // no .. gets out: URL took them away
  const file = name === '.' ? 'index.html' : name
  const found = existsSync(join(DIST, file)) ? statSync(join(DIST, file)) : null
  // the run's own address is one: its pictures are in run/
  if (found?.isDirectory() && !pathname.endsWith('/')) return response.writeHead(301, { Location: `${pathname}/` }).end()
  // a page of the version before, whose table is not there any more: once, for the test that asks with a cookie
  if (name === ENTRY.replace(/-.*/, '-before.js')) return send(200, name, read(ENTRY).replace(/RunPage-[\w-]+\.js/g, 'RunPage-before.js'))
  if (!found?.isFile() && /before=1/.test(request.headers.cookie ?? '')) {
    response.setHeader('Set-Cookie', 'before=; Max-Age=0; Path=/')
    return send(404, '404.html', read('404.html').replace(ENTRY, ENTRY.replace(/-.*/, '-before.js')))
  }
  return found?.isFile() ? send(200, file, readFileSync(join(DIST, file))) : send(404, '404.html', read('404.html'))
}).listen(5190)
