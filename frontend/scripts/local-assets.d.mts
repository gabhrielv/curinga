import type { Plugin } from 'vite'

export function localAssets(backend: string, stockfish: Map<string, Buffer>): Plugin
