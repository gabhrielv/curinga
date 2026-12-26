interface ImportMetaEnv {
  /** '1' in the build with no server: the game runs in the browser alone. */
  readonly VITE_LOCAL: string
  /** What that build downloads, by scripts/local-assets.mjs. */
  readonly LOCAL_FILES: { pyodide: string; app: string; bytes: number; stockfish: string }
}
