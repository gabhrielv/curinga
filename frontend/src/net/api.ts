import createClient from 'openapi-fetch'
import { ApiError, toApiError } from './errors'
import type { paths } from './schema'

// fetch is resolved per call (not captured at import) so tests and polyfills can replace it
export const api = createClient<paths>({
  // absolute base so Request() also works outside the browser (jsdom/Node)
  baseUrl: typeof window === 'undefined' ? '' : window.location.origin,
  // same-origin, not include: the session cookie must never follow a configurable base URL
  credentials: 'same-origin',
  fetch: (request: Request) => globalThis.fetch(request),
})

interface FetchResult<T> {
  data?: T
  error?: unknown
  response: Response
}

/** Returns data or throws ApiError with the envelope's code. */
export async function unwrap<T>(request: Promise<FetchResult<T>>): Promise<T> {
  let result: FetchResult<T>
  try {
    result = await request
  } catch {
    throw new ApiError({ code: 'NETWORK', message: 'network error' }, 0)
  }
  if (result.error !== undefined || !result.response.ok) {
    throw toApiError(result.error, result.response.status)
  }
  return result.data as T
}
