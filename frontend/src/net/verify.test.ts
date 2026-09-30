import { describe, expect, it } from 'vitest'
import { verifyCommit } from './verify'

describe('verifyCommit', () => {
  it('matches the backend commit SHA-256(seed || match_id)', async () => {
    await expect(verifyCommit('00'.repeat(16), 'match-1', '4b18f951572b27117c9b0b227b27e84abead9eed760bde02ad1dcbdbc0afa75a')).resolves.toBe(true)
    await expect(verifyCommit('01'.repeat(16), 'match-1', '4b18f951572b27117c9b0b227b27e84abead9eed760bde02ad1dcbdbc0afa75a')).resolves.toBe(false)
    await expect(verifyCommit('zz', 'match-1', '4b18f951572b27117c9b0b227b27e84abead9eed760bde02ad1dcbdbc0afa75a')).resolves.toBe(false)
  })
})
