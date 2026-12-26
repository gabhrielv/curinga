import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')

it('the address of a file of public/ is written by asset() alone', () => {
  const folders = readdirSync(join(root, 'public'), { withFileTypes: true }).filter((entry) => entry.isDirectory())
  const fromTheRoot = new RegExp(`['"\`(]/(${folders.map((entry) => entry.name).join('|')})/`)
  const wrong = readdirSync(join(root, 'src'), { recursive: true })
    .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path))
    .filter((path) => fromTheRoot.test(readFileSync(join(root, 'src', path), 'utf8')))
  expect(wrong).toEqual([]) // a / in front leaves the site when it is in a folder; in CSS, Vite sees to it
})
