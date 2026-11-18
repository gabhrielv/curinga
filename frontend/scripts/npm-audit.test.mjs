import { describe, expect, it } from 'vitest'
import { ALLOW, judge } from './npm-audit.mjs'

/** An `npm audit --json` report (v2) with these advisories, those of one package in its `via`, plus a package
 * that only depends on the vulnerable ones (its `via` holds names, not advisories). */
const report = (...advisories) => {
  const vulnerabilities = {}
  for (const [id, name, severity] of advisories) {
    vulnerabilities[name] ??= { name, severity, via: [] }
    vulnerabilities[name].via.push({ source: 1, name, url: `https://github.com/advisories/${id}`, severity, range: '<=1.0.0' })
  }
  if (advisories.length) vulnerabilities.vite = { name: 'vite', severity: 'high', via: [...new Set(advisories.map(([, name]) => name))] }
  return { auditReportVersion: 2, vulnerabilities }
}
const allow = [{ id: 'GHSA-aaaa-bbbb-cccc', package: 'picomatch', until: '2026-12-18', why: 'no fixed version' }]

describe('npm audit with a dated allowlist', () => {
  it('passes a clean tree', () => {
    expect(judge(report(), [], '2026-11-18')).toEqual([])
  })

  it('fails on a high or critical advisory, as --audit-level=high does, and lets moderate and low through', () => {
    expect(judge(report(['GHSA-1111-2222-3333', 'lodash', 'high']), [], '2026-11-18')).toEqual(['GHSA-1111-2222-3333 (lodash, high)'])
    expect(judge(report(['GHSA-1111-2222-3333', 'lodash', 'critical']), [], '2026-11-18')).toHaveLength(1)
    expect(judge(report(['GHSA-1111-2222-3333', 'lodash', 'moderate'], ['GHSA-4444-5555-6666', 'ms', 'low']), [], '2026-11-18')).toEqual([])
  })

  it('lets an allowed advisory through until its date, and fails it after', () => {
    const r = report(['GHSA-aaaa-bbbb-cccc', 'picomatch', 'high'])
    expect(judge(r, allow, '2026-11-18')).toEqual([])
    expect(judge(r, allow, '2026-12-18')).toEqual([])
    expect(judge(r, allow, '2026-12-19')).toEqual(['GHSA-aaaa-bbbb-cccc (picomatch): its allowance ran out on 2026-12-18; look at it again'])
  })

  it('an allowance covers its own advisory only', () => {
    const r = report(['GHSA-aaaa-bbbb-cccc', 'picomatch', 'high'], ['GHSA-1111-2222-3333', 'picomatch', 'high'])
    expect(judge(r, allow, '2026-11-18')).toEqual(['GHSA-1111-2222-3333 (picomatch, high)'])
  })

  it('fails when an allowed advisory is no longer reported: the fix landed, so the entry goes', () => {
    expect(judge(report(), allow, '2026-11-18')).toEqual(['GHSA-aaaa-bbbb-cccc (picomatch) is no longer reported: remove it from the allowlist'])
  })

  it('fails when npm audit itself fails (no registry), instead of passing an empty report', () => {
    expect(judge({ error: { code: 'ENOTFOUND', summary: 'request to the registry failed' } }, allow, '2026-11-18'))
      .toEqual(['npm audit failed: request to the registry failed'])
  })

  it('every allowance names its package, says why, and expires within 45 days of being written', () => {
    for (const a of ALLOW) {
      expect(a.id).toMatch(/^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/)
      expect(a.package && a.why).toBeTruthy()
      expect(a.until).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(new Date(a.until).getTime() - new Date(a.since).getTime()).toBeLessThanOrEqual(45 * 86_400_000)
    }
  })
})
