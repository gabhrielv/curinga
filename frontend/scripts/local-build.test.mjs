import { join } from 'node:path'
import { build } from 'vite'
import { expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')
const output = async (config) => (await build({ root, configFile: join(root, config), logLevel: 'silent', build: { write: false } })).output
const built = async (config) => {
  return (await output(config)).map((file) => ({ name: file.fileName, text: file.type === 'chunk' ? file.code : String(file.source) }))
}
const withPyodide = (files) => files.filter((file) => /pyodide|stockfish-/i.test(file.name + file.text)).map((file) => file.name)

/** The code that the page asks for before it shows anything: the entry and all it imports, not what it imports on demand. */
const firstLoad = (files) => {
  const chunks = new Map(files.filter((file) => file.type === 'chunk').map((chunk) => [chunk.fileName, chunk]))
  const first = new Set([...chunks.values()].filter((chunk) => chunk.isEntry).map((chunk) => chunk.fileName))
  for (const name of first) for (const next of chunks.get(name)?.imports ?? []) first.add(next)
  return [...first].flatMap((name) => chunks.get(name)?.moduleIds ?? [])
}

it('the hub opens without the code of the tables, of the run and of the victory', async () => {
  const modules = firstLoad(await output('vite.config.ts'))
  expect(modules.some((id) => id.endsWith('/src/pages/HubPage.tsx'))).toBe(true)
  expect(modules.filter((id) => /node_modules\/(gsap|canvas-confetti)\/|\/src\/(games\/kit\/render|run\/pause|rewards\/VictoryScreen)/.test(id))).toEqual([])
}, 60_000)

it("the server's build has nothing of the game that runs in the browser", async () => {
  expect(withPyodide(await built('vite.config.ts'))).toEqual([])
}, 60_000)

it("the browser's build carries its Python, under names that change with it", async () => {
  const files = await built('vite.local.config.ts')
  expect(files.map((file) => file.name)).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/^local\/app-[0-9a-f]{12}\.json$/),
      expect.stringMatching(/^local\/pyodide-[\d.]+\/pyodide\.asm\.wasm$/),
      expect.stringMatching(/^local\/stockfish-[\d.]+\/stockfish-19-lite-single\.wasm$/),
      expect.stringMatching(/^local\/stockfish-[\d.]+\/Copying\.txt$/), // the GPL goes with it
      expect.stringMatching(/^local\/stockfish-[\d.]+\/README\.txt$/),
    ]),
  )
  const [page, lost] = ['index.html', '404.html'].map((name) => files.find((file) => file.name === name)?.text)
  expect(page).toContain('Content-Security-Policy')
  expect(page).toMatch(/src="\/curinga\/assets\//)
  expect(lost).toBe(page) // GitHub Pages: a run's address opens the game too
  expect(withPyodide(files)).toEqual(expect.arrayContaining([expect.stringMatching(/^assets\/worker-/)]))
}, 60_000)
