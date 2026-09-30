import { describe, expect, it } from 'vitest'
import { ApiError, errorText, parseEnvelope, toApiError } from './errors'

describe('error envelope', () => {
  it('reads the code-as-key envelope', () => {
    expect(parseEnvelope({ error: { ILLEGAL_ACTION: { message: 'nope' } } })).toEqual({ code: 'ILLEGAL_ACTION', message: 'nope' })
  })
  it('rejects shapes that are not our envelope', () => {
    expect(parseEnvelope({ detail: 'x' })).toBeNull()
    expect(parseEnvelope({ error: { A: {}, B: {} } })).toBeNull()
    expect(parseEnvelope(null)).toBeNull()
  })
  it('translates by code with the server message as fallback', () => {
    const t = (key: string, opts?: Record<string, unknown>) => (key === 'errors.ROOM_FULL' ? 'Cheia' : String(opts?.defaultValue))
    expect(errorText(t, toApiError({ error: { ROOM_FULL: { message: 'full' } } }, 409))).toBe('Cheia')
    expect(errorText(t, new ApiError({ code: 'NEW_CODE', message: 'server text' }, 400))).toBe('server text')
  })
})
