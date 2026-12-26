import { join } from 'node:path'
import { build } from 'vite'
import { expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')
const built = async (config) => {
  const { output } = await build({ root, configFile: join(root, config), logLevel: 'silent', build: { write: false } })
  return output.map((file) => ({ name: file.fileName, text: file.type === 'chunk' ? file.code : String(file.source) }))
}
const withPyodide = (files) => files.filter((file) => /pyodide|stockfish-/i.test(file.name + file.text)).map((file) => file.name)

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
