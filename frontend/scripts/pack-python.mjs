// The Python the browser runs, as one JSON of texts by path: the engine whole, and of the rest what
// app/local reaches by its imports. It fails if any of it needs what is not there.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const FORBIDDEN = ['fastapi', 'starlette', 'sqlalchemy', 'asyncpg', 'pydantic', 'pydantic_settings', 'argon2']

/** The modules a file imports as it runs: what is there for the types alone does not count. */
function importsOf(text) {
  const running = text.replace(/^if TYPE_CHECKING:\n(?:[ \t]+.*\n|\n)*/gm, '')
  const found = []
  for (const [, from, inside, line] of running.matchAll(/^[ \t]*from[ \t]+([\w.]+)[ \t]+import[ \t]+(?:\(([^)]*)\)|(.*))/gm)) {
    const names = (inside ?? line).replace(/#.*/g, '').split(',')
    found.push({ module: from, names: names.map((name) => name.trim().split(/\s+/)[0]).filter(Boolean) })
  }
  for (const [, line] of running.matchAll(/^[ \t]*import[ \t]+([\w., \t]+)/gm)) {
    for (const name of line.split(',')) found.push({ module: name.trim().split(/\s+/)[0], names: [] })
  }
  return found
}

function pythonIn(backend, folder) {
  return readdirSync(join(backend, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.py'))
    .map((entry) => join(entry.parentPath, entry.name).slice(backend.length + 1))
}

export function packPython(backend) {
  const files = {}
  const fileOf = (module) => {
    const path = module.replaceAll('.', '/')
    return [`${path}.py`, `${path}/__init__.py`].find((file) => existsSync(join(backend, file)))
  }
  const take = (file) => {
    if (file in files) return
    files[file] = readFileSync(join(backend, file), 'utf8')
    for (const { module, names } of importsOf(files[file])) {
      if (FORBIDDEN.includes(module.split('.')[0])) throw new Error(`${file} imports ${module}, which the browser does not have`)
      if (module.split('.')[0] !== 'app') continue
      const parts = module.split('.')
      const packages = parts.map((_, n) => parts.slice(0, n + 1).join('.'))
      for (const needed of packages) {
        const found = fileOf(needed)
        if (!found) throw new Error(`${file} imports ${module}, which is not there`)
        take(found)
      }
      for (const name of names) {
        const found = fileOf(`${module}.${name}`) // a module of the package, or just one of its names
        if (found) take(found)
      }
    }
  }
  for (const file of [...pythonIn(backend, 'app/engine'), ...pythonIn(backend, 'app/local')]) take(file)
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)))
}
