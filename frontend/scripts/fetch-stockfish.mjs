// Stockfish for the game in the browser (spec 2026-12-25 §4). It is not in the repository: the build
// takes the version written here, and no other file than the ones with these sums.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const VERSION = '19.0.2'
const RELEASE = `https://github.com/nmrugg/stockfish.js/releases/download/v${VERSION}`
/** The small net, one thread: the page needs no special header to run it. */
export const STOCKFISH = {
  'stockfish-19-lite-single.js': {
    url: `${RELEASE}/stockfish-19-lite-single.js`,
    sha256: '2ecba87750dc4dbd47085c1975610980f0cedba87ebab2e47a91f43ba5c3404c',
  },
  'stockfish-19-lite-single.wasm': {
    url: `${RELEASE}/stockfish-19-lite-single.wasm`,
    sha256: 'ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de',
  },
  'Copying.txt': {
    url: `https://raw.githubusercontent.com/nmrugg/stockfish.js/v${VERSION}/Copying.txt`,
    sha256: '0b383d5a63da644f628d99c33976ea6487ed89aaa59f0b3257992deac1171e6b',
  },
}
const CACHE = join(import.meta.dirname, '..', 'node_modules', '.cache', `stockfish-${VERSION}`)

/** The files by name, from `folder` or from the network. */
export async function fetchStockfish(files = STOCKFISH, folder = CACHE, get = fetch) {
  mkdirSync(folder, { recursive: true })
  const found = await Promise.all(
    Object.entries(files).map(async ([name, { url, sha256 }]) => {
      const sum = (file) => createHash('sha256').update(file).digest('hex')
      const path = join(folder, name)
      if (existsSync(path) && sum(readFileSync(path)) === sha256) return [name, readFileSync(path)]
      const response = await get(url)
      if (!response.ok) throw new Error(`${name}: ${response.status} from ${url}`)
      const file = Buffer.from(await response.arrayBuffer())
      if (sum(file) !== sha256) throw new Error(`${name} is not the file we chose: its SHA-256 is ${sum(file)}`)
      writeFileSync(path, file)
      return [name, file]
    }),
  )
  return new Map(found)
}
