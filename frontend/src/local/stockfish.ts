/** app/local/stockfish.py's Engine: it takes a line at a time. */
export interface Engine {
  send(line: string): void
  stop(): void
}
/** Hears what the engine says, a line at a time; undefined when it broke. */
type Hear = (line: string | undefined) => void

/** Opens Stockfish in a worker of its own. Its files come when it is first asked for, and an engine we
 * gave up on does not stop their download: on a slow network the next question finds them here. */
export function stockfishAt(script: string, wasm: string): (hear: Hear) => Engine {
  let files: Promise<unknown> | null = null
  const download = () =>
    (files ??= Promise.all([script, wasm].map((url) => fetch(url).then((file) => file.arrayBuffer()))).catch((error: unknown) => {
      files = null
      throw error
    }))

  return (hear) => {
    let worker: Worker | null = null
    let early: string[] = []
    let stopped = false
    const broke = () => {
      if (!stopped) hear(undefined)
    }
    const begin = () => {
      if (stopped) return
      worker = new Worker(script) // from the browser's cache; it finds the wasm beside itself
      worker.onmessage = (event: MessageEvent<string>) => {
        for (const line of stopped ? [] : event.data.split('\n')) hear(line)
      }
      worker.onerror = (event) => {
        event.preventDefault()
        broke()
      }
      for (const line of early) worker.postMessage(line)
      early = []
    }
    download().then(begin).catch(broke)
    return {
      send(line) {
        if (worker) worker.postMessage(line)
        else early.push(line)
      },
      stop() {
        stopped = true
        worker?.terminate()
      },
    }
  }
}
