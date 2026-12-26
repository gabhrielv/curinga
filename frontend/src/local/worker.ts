/// <reference lib="webworker" />
import type { FromWorker, ToWorker } from './messages'
import { openSave, type Save } from './save'
import { stockfishAt } from './stockfish'

declare const self: DedicatedWorkerGlobalScope

/** app/local/game.py's LocalGame, as Pyodide hands it over. Python's None is undefined here: null is not. */
interface LocalGame {
  start(): Promise<void>
  request(method: string, path: string, body: string | undefined): Promise<{ toJs(): [number, string]; destroy(): void }>
  open(conn: number): Promise<void>
  receive(conn: number, text: string): Promise<void>
  close(conn: number): Promise<void>
}

const FILES = import.meta.env.LOCAL_FILES
const START = `
from pyodide.ffi import create_proxy

from app.local.game import LocalGame
from app.local.stockfish import BrowserStockfish
from app.local.store import NewerSaveError

def open_game(saved, save, send, locale, open_engine):
    # the engine goes on speaking after the call that opened it
    stockfish = BrowserStockfish(lambda hear: open_engine(create_proxy(hear)))
    try:
        return LocalGame(saved, save, send, stockfish=stockfish, locale=locale)
    except NewerSaveError:
        return None

open_game
`
const say = (message: FromWorker) => self.postMessage(message)

/** A file of this version is not there any more: a newer one was published. */
let replaced = false

/** Counts what is downloaded, whoever asks for it. */
function countDownloads(): void {
  const original = self.fetch.bind(self)
  let got = 0
  self.fetch = async (...args) => {
    const response = await original(...args)
    if (response.status === 404) replaced = true
    if (!response.ok) throw new Error(`${response.status} for ${response.url}`)
    if (!response.body) return response
    const counted = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          got += chunk.byteLength
          say({ kind: 'loading', progress: Math.min(got / FILES.bytes, 1) })
          controller.enqueue(chunk)
        },
      }),
    )
    return new Response(counted, { status: response.status, headers: response.headers })
  }
}

/** The save, or none where the browser does not let us keep one: the game plays all the same. */
async function saveOrNone(): Promise<{ saved: string | null; write: Save['write'] }> {
  try {
    const save = await openSave()
    return { saved: await save.read(), write: (document) => save.write(document) }
  } catch (error) {
    return { saved: null, write: () => Promise.reject(error) }
  }
}

async function start(base: string, locale: string): Promise<LocalGame | null> {
  countDownloads()
  const indexURL = base + FILES.pyodide
  const [{ loadPyodide }, app, save] = await Promise.all([
    import(/* @vite-ignore */ `${indexURL}pyodide.mjs`) as Promise<typeof import('pyodide')>,
    fetch(base + FILES.app).then((response) => response.json() as Promise<Record<string, string>>),
    saveOrNone(),
  ])
  const python = await loadPyodide({ indexURL })
  for (const [path, text] of Object.entries(app)) {
    python.FS.mkdirTree(`/curinga/${path.slice(0, path.lastIndexOf('/'))}`)
    python.FS.writeFile(`/curinga/${path}`, text)
  }
  python.runPython('import sys; sys.path.insert(0, "/curinga")')

  let saving = true
  const write = async (document: string) => {
    const ok = await save.write(document).then(
      () => true,
      () => false,
    )
    if (ok !== saving) say({ kind: 'saving', ok })
    saving = ok
    if (!ok) throw new Error('not saved')
  }
  const send = (conn: number, text: string) => say({ kind: 'said', conn, text })
  const openGame = python.runPython(START) as (saved: string | undefined, save: unknown, send: unknown, locale: string, stockfish: unknown) => LocalGame | undefined
  const game = openGame(save.saved ?? undefined, write, send, locale, stockfishAt(base + FILES.stockfish, (base + FILES.stockfish).replace(/js$/, 'wasm')))
  if (!game) return null
  await game.start()
  return game
}

let game: Promise<LocalGame | null> | null = null

async function answer(message: ToWorker): Promise<void> {
  if (message.kind === 'start') {
    game = start(message.base, message.locale)
    say({ kind: (await game) ? 'ready' : 'outdated' })
    return
  }
  const server = await game
  if (!server) return // it was told already
  switch (message.kind) {
    case 'request': {
      const result = await server.request(message.method, message.path, message.body ?? undefined)
      const [status, body] = result.toJs()
      result.destroy()
      return say({ kind: 'answer', id: message.id, status, body })
    }
    case 'open':
      await server.open(message.conn)
      return say({ kind: 'opened', conn: message.conn })
    case 'say':
      return server.receive(message.conn, message.text)
    case 'close':
      return server.close(message.conn)
  }
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  // The game answers its own errors: one that comes up to here is of Python itself, and it is over.
  answer(event.data).catch((error: unknown) => {
    console.error(error)
    say({ kind: replaced ? 'outdated' : 'failed' })
  })
}
