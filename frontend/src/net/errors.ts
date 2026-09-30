export interface ErrorInfo {
  code: string
  message: string
}

/** Our envelope: {"error": {"<CODE>": {"message": "..."}}} — exactly one key. */
export function parseEnvelope(body: unknown): ErrorInfo | null {
  if (typeof body !== 'object' || body === null || !('error' in body)) return null
  const inner = (body as { error: unknown }).error
  if (typeof inner !== 'object' || inner === null) return null
  const entries = Object.entries(inner as Record<string, unknown>)
  if (entries.length !== 1) return null
  const [code, detail] = entries[0]!
  const message =
    typeof detail === 'object' && detail !== null && typeof (detail as { message?: unknown }).message === 'string'
      ? (detail as { message: string }).message
      : code
  return { code, message }
}

export class ApiError extends Error {
  readonly code: string
  readonly status: number

  constructor(info: ErrorInfo, status: number) {
    super(info.message)
    this.name = 'ApiError'
    this.code = info.code
    this.status = status
  }
}

export function toApiError(body: unknown, status: number): ApiError {
  return new ApiError(parseEnvelope(body) ?? { code: status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST', message: '' }, status)
}

/** Text for the user: translated by code, server message as fallback. */
export function errorText(t: (key: string, opts?: Record<string, unknown>) => string, err: unknown): string {
  if (err instanceof ApiError) return t(`errors.${err.code}`, { defaultValue: err.message })
  return t('errors.NETWORK')
}
