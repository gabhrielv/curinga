import { describe, expect, it } from 'vitest'
import { isMatchId, isReplayPath, isRoomToken } from './links'

describe('room and replay links', () => {
  it('accepts only the server-made room token shape (43 base64url characters)', () => {
    expect(isRoomToken('a'.repeat(43))).toBe(true)
    expect(isRoomToken('Ab9_-'.repeat(8) + 'xyz')).toBe(true)
    for (const bad of ['', '..', '../../api/me', 'a'.repeat(42), 'a'.repeat(44), 'a'.repeat(42) + '/', 'a'.repeat(42) + '%']) {
      expect(isRoomToken(bad)).toBe(false)
    }
  })

  it('follows only replay paths on this site', () => {
    expect(isReplayPath('/replay/0b0f7a2e-1d3c-4e5f-8a9b-0c1d2e3f4a5b')).toBe(true)
    for (const bad of ['https://evil.example/replay/x', '//evil.example', '/replay/../../me', '/replay/', 'javascript:alert(1)']) {
      expect(isReplayPath(bad)).toBe(false)
    }
  })

  it('accepts only UUID match ids', () => {
    expect(isMatchId('0b0f7a2e-1d3c-4e5f-8a9b-0c1d2e3f4a5b')).toBe(true)
    for (const bad of ['', '..', 'match-1', '0b0f7a2e-1d3c-4e5f-8a9b-0c1d2e3f4a5b/x']) expect(isMatchId(bad)).toBe(false)
  })
})
