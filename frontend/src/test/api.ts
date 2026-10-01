import { vi } from 'vitest'

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** The server's error envelope: {"error": {"<CODE>": {"message": ...}}}. */
export const envelope = (code: string, status: number) => json({ error: { [code]: { message: code } } }, status)

type Route = unknown | ((request: Request) => unknown)

/**
 * Stubs fetch with a tiny fake API keyed by "METHOD /path". A route returns a Response, or a
 * body sent as JSON 200. Unknown routes answer 404 with the envelope. Returns the fetch spy.
 */
export function mockApi(routes: Record<string, Route>) {
  const fetch = vi.fn(async (request: Request) => {
    const key = `${request.method} ${new URL(request.url).pathname}`
    if (!(key in routes)) return envelope('NOT_FOUND', 404)
    const route = routes[key]
    // The handler reads a clone, so bodiesOf() can still read the original afterwards.
    const result = typeof route === 'function' ? await (route as (r: Request) => unknown)(request.clone()) : route
    return result instanceof Response ? result : json(result)
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

/** Bodies of the calls made to "METHOD /path", parsed as JSON. */
export async function bodiesOf(fetch: ReturnType<typeof mockApi>, key: string): Promise<unknown[]> {
  const requests = fetch.mock.calls
    .map(([request]) => request)
    .filter((request) => `${request.method} ${new URL(request.url).pathname}` === key)
  return Promise.all(requests.map((request) => request.clone().json()))
}

export const me = (overrides: Record<string, unknown> = {}) => ({
  id: '00000000-0000-4000-8000-000000000001',
  username: 'ana_1',
  is_guest: false,
  locale: 'pt-BR',
  settings: {},
  ...overrides,
})
