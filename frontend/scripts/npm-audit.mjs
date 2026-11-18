// CI's npm audit (.github/workflows/frontend.yml): `npm audit --audit-level=high` over the whole tree, with
// a short allowlist for advisories that no published version fixes yet. Each allowance is dated: past its
// date the audit fails again, so it is looked at, and once npm stops reporting it the audit fails until the
// entry goes, so nothing stays allowed by accident.
//   node scripts/npm-audit.mjs
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/** Advisories let through while no published version fixes them. */
export const ALLOW = [
  {
    id: 'GHSA-fc5q-39xc-vjpf',
    package: 'picomatch',
    since: '2026-11-18',
    until: '2026-12-18',
    why: 'ReDoS through repeated extglobs in picomatch <=4.0.7, every published version (via vite, vitest and '
      + 'tinyglobby). It runs only in the build tools, on our own globs, and never ships in the bundle.',
  },
]

const RANK = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 }

/** What fails the audit, as lines to print (none: it passes): a high or critical advisory with no allowance
 * or past its date, an allowance npm no longer reports, or npm audit failing itself. */
export function judge(report, allow = ALLOW, today = new Date().toISOString().slice(0, 10)) {
  if (report.error) return [`npm audit failed: ${report.error.summary ?? report.error.code ?? 'unknown error'}`]
  const found = new Map()
  for (const [name, v] of Object.entries(report.vulnerabilities ?? {})) {
    for (const via of v.via ?? []) {
      // a package that only depends on a vulnerable one names it; the advisory itself is an object
      if (typeof via !== 'object' || !via.url) continue
      found.set(via.url.split('/').pop(), { package: via.name ?? name, severity: via.severity })
    }
  }
  const problems = []
  for (const [id, f] of found) {
    if ((RANK[f.severity] ?? RANK.critical) < RANK.high) continue
    const entry = allow.find((a) => a.id === id)
    if (!entry) problems.push(`${id} (${f.package}, ${f.severity})`)
    else if (today > entry.until) problems.push(`${id} (${f.package}): its allowance ran out on ${entry.until}; look at it again`)
  }
  for (const a of allow) if (!found.has(a.id)) problems.push(`${a.id} (${a.package}) is no longer reported: remove it from the allowlist`)
  return problems
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let out
  try {
    out = execFileSync('npm', ['audit', '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  } catch (e) {
    out = e.stdout // npm audit exits 1 when it reports anything; the report is still on stdout
  }
  const problems = judge(JSON.parse(out))
  for (const a of ALLOW) console.log(`allowed until ${a.until}: ${a.id} (${a.package}): ${a.why}`)
  if (problems.length) {
    console.error(`npm audit: ${problems.length} problem(s)\n${problems.map((p) => `  ${p}`).join('\n')}`)
    process.exit(1)
  }
  console.log('npm audit: no high or critical advisory outside the allowlist')
}
