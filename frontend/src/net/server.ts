import type { SocketLike } from './ws'

/**
 * How the server is reached: over the network, unless the game carries its own (src/local).
 * fetch is resolved per call (not captured at import) so tests and polyfills can replace it.
 */
export const server = {
  fetch: (request: Request): Promise<Response> => globalThis.fetch(request),
  socket: (url: string): SocketLike => new WebSocket(url) as unknown as SocketLike,
}
