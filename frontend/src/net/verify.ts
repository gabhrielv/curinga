/** Recomputes SHA-256(seed || match_id) in the browser and compares it with the commitment. */
export async function verifyCommit(seedHex: string, matchId: string, commit: string): Promise<boolean> {
  if (!/^[0-9a-f]{32}$/i.test(seedHex)) return false
  const seed = new Uint8Array(seedHex.match(/../g)!.map((byte) => parseInt(byte, 16)))
  const id = new TextEncoder().encode(matchId)
  const data = new Uint8Array(seed.length + id.length)
  data.set(seed)
  data.set(id, seed.length)
  const digest = await crypto.subtle.digest('SHA-256', data)
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  return hex === commit.toLowerCase()
}
