import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { fetchStockfish } from './fetch-stockfish.mjs'

const file = { url: 'https://example.test/sf.js', sha256: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824' } // "hello"
const folder = () => mkdtempSync(join(tmpdir(), 'stockfish-'))

it('downloads each file once, and keeps it', async () => {
  const into = folder()
  const get = vi.fn(async () => new Response('hello'))
  const first = await fetchStockfish({ 'sf.js': file }, into, get)
  expect(first.get('sf.js').toString()).toBe('hello')
  await fetchStockfish({ 'sf.js': file }, into, get)
  expect(get).toHaveBeenCalledOnce()
})

it('takes no file but the one we chose, from the network or from the folder', async () => {
  const into = folder()
  await expect(fetchStockfish({ 'sf.js': file }, into, async () => new Response('other'))).rejects.toThrow(/sf\.js/)
  await expect(fetchStockfish({ 'sf.js': file }, into, async () => new Response('', { status: 503 }))).rejects.toThrow(/503/)
  writeFileSync(join(into, 'sf.js'), 'changed')
  await fetchStockfish({ 'sf.js': file }, into, async () => new Response('hello'))
  expect(readFileSync(join(into, 'sf.js'), 'utf8')).toBe('hello')
})
