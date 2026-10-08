import { describe, expect, it } from 'vitest'
import { isRoomToken } from './links'

describe('room links', () => {
  it('accepts only the server-made room token shape (43 base64url characters)', () => {
    expect(isRoomToken('a'.repeat(43))).toBe(true)
    expect(isRoomToken('Ab9_-'.repeat(8) + 'xyz')).toBe(true)
    for (const bad of ['', '..', '../../api/me', 'a'.repeat(42), 'a'.repeat(44), 'a'.repeat(42) + '/', 'a'.repeat(42) + '%']) {
      expect(isRoomToken(bad)).toBe(false)
    }
  })
})
