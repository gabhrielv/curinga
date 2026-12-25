/** A development page (/dev/run, dev builds only): a run's art and words on the server's views from
 * the fixtures (backend/scripts/run_view_fixtures.py), to look at them together.
 *   ?c=<creditor>   whose desk (default casa)
 *   ?wide           the computer's desk, with the ledger open */

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Art, blobOf, inkOf, loadArt, type Rarity, sealOf } from '../art'
import fixtures from './fixtures.json'

const { catalog } = fixtures

export function DevRun() {
  const { t } = useTranslation()
  const params = new URLSearchParams(window.location.search)
  const creditor = params.get('c') ?? 'casa'
  const wide = params.has('wide')
  const [art, setArt] = useState<Art | null>(null)
  useEffect(() => { void loadArt(creditor, wide).then(setArt) }, [creditor, wide])
  if (!art) return null
  return (
    <main className="min-h-dvh bg-cover bg-fixed p-4 font-body font-semibold text-ink" style={{ backgroundImage: `url(${art.desk})` }}>
      <header className="flex flex-wrap items-center gap-4 text-leather-text">
        {[art.left, art.page, art.cover, art.emblem, art.pen].map((src) => src && <img key={src} src={src} alt="" className="h-56" />)}
        <p><span className="font-display text-2xl">{t(`run.creditors.${creditor}.name`)}</span><br />{t(`run.creditors.${creditor}.line`)}</p>
      </header>
      <ul className="mt-4 grid gap-3 md:grid-cols-2">
        {catalog.benefits.map(({ id, rarity }) => (
          <li key={id} className="grid grid-cols-[48px_1fr] items-center gap-3 bg-paper p-3 lg:grid-cols-[48px_1fr_auto]">
            <i className="size-12 bg-ink" style={{ mask: `url(${inkOf(id)}) center / contain no-repeat` }} />
            <p><span className="font-display text-lg">{t(`run.benefits.${id}.name`)}</span><br />{t(`run.benefits.${id}.text`)}</p>
            <span className="col-span-full flex lg:col-auto">
              {[blobOf(rarity as Rarity), ...[null, 'cash', 'clean', 'guarantor'].map((style) => sealOf({ benefit: id, style }))].map((src) => (
                <img key={src} src={src} alt="" className="size-14" />
              ))}
            </span>
          </li>
        ))}
      </ul>
    </main>
  )
}
