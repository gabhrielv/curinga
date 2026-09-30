import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, unwrap } from './api'
import { ApiError } from './errors'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

async function failure(request: Promise<unknown>): Promise<ApiError> {
  const err: unknown = await request.then(
    () => null,
    (e: unknown) => e,
  )
  if (!(err instanceof ApiError)) throw new Error(`expected an ApiError, got ${String(err)}`)
  return err
}

describe('unwrap', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('returns the data of a successful response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ status: 'ok' })))
    await expect(unwrap(api.GET('/api/health'))).resolves.toEqual({ status: 'ok' })
  })

  it('sends the session cookie, but only to our own origin', async () => {
    const fetch = vi.fn(async (_request: Request) => json({ status: 'ok' }))
    vi.stubGlobal('fetch', fetch)
    await unwrap(api.GET('/api/health'))
    expect(fetch.mock.calls[0]?.[0].credentials).toBe('same-origin')
  })

  it('throws the envelope code as an ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: { ROOM_FULL: { message: 'full' } } }, 409)))
    const err = await failure(unwrap(api.GET('/api/rooms/{token}', { params: { path: { token: 'abc' } } })))
    expect(err).toMatchObject({ code: 'ROOM_FULL', status: 409, message: 'full' })
  })

  it('maps a response without our envelope by status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Bad Gateway', { status: 502 })))
    expect(await failure(unwrap(api.GET('/api/health')))).toMatchObject({ code: 'INTERNAL_ERROR', status: 502 })
  })

  it('turns a failed connection into NETWORK', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
    expect(await failure(unwrap(api.GET('/api/health')))).toMatchObject({ code: 'NETWORK', status: 0 })
  })
})
