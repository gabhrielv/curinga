/** A development page (/dev/run, dev builds only): the run's desk on the server's views from the
 * fixtures (backend/scripts/run_view_fixtures.py), to look at it without playing up to there.
 *   ?scene=start | start-level | start-infinite | bless | drawn | map | worry | walk | art
 *   ?c=<creditor>   whose desk (default casa)
 *   ?floors=<n>     map only: how far up I am (default 4)
 *   ?wide           art only: the computer's desk, with the ledger open */

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RunView } from '../../net/protocol'
import { type Art, blobOf, inkOf, loadArt, type Rarity, sealOf } from '../art'
import { CREDITORS } from '../creditors'
import { Desk } from '../desk/Desk'
import { Start } from '../desk/Start'
import fixtures from './fixtures.json'

const { catalog } = fixtures
const views = fixtures.views as unknown as Record<string, RunView>
const map = views.map!
/** The first `floors` stops of some way up the map. */
const wayUp = (floors: number) => {
  const path: string[] = []
  for (let next = ['1-2']; path.length < floors; next = map.map.find((stop) => stop.id === path.at(-1))!.to) path.push(next.at(-1)!)
  return path
}
const mine = (count: number) => catalog.benefits.slice(0, count).map(({ id }, i) => ({
  uid: i + 1, benefit: id, price: i % 3 ? catalog.prices[i]! : null, style: [null, 'cash', 'clean', 'guarantor'][i % 4]!, off: i === 4, break_cost: 0,
}))

type Scene = (creditor: string) => RunView
const on = (creditor: string) => ({ creditor, limit: CREDITORS.find(({ id }) => id === creditor)!.limit, slots: CREDITORS.find(({ id }) => id === creditor)!.slots })
const climbed = (creditor: string, floors: number, deals: number) => {
  const path = wayUp(floors)
  const open = floors ? map.map.find((stop) => stop.id === path.at(-1))!.to : map.open
  return { ...map, ...on(creditor), path, lost: path.slice(1, 2), open, deals: mine(deals), used: deals }
}
const SCENES: Record<string, Scene> = {
  bless: (c) => ({ ...views.blessing!, ...on(c) }) as RunView,
  drawn: (c) => ({ ...views.blessing!, ...on(c), ascension: 10, infinite: 2, changes: ['a1', 'a10', 'limit', 'no_styles'] }) as RunView,
  map: (c) => ({ ...climbed(c, Number(new URLSearchParams(window.location.search).get('floors') ?? 4), c === 'agiota' ? 12 : 3), debt: 12_500, fichas: 13_500, waiting: ['two_free'] }) as RunView,
  worry: (c) => ({ ...climbed(c, 6, 2), debt: 41_200, fichas: 128_000 }) as RunView,
}

export function DevRun() {
  const params = new URLSearchParams(window.location.search)
  const creditor = params.get('c') ?? 'casa', scene = params.get('scene') ?? 'map'
  if (scene === 'art') return <Pictures creditor={creditor} wide={params.has('wide')} />
  return (
    <div className="h-dvh">
      {scene.startsWith('start') ? <Beginning open={{ ascension: scene === 'start' ? 0 : scene === 'start-level' ? 3 : 10, infinite: scene === 'start-infinite' ? 2 : 0 }} />
        : <Table key={scene} first={SCENES[scene]!(creditor)} opening={scene === 'drawn'} />}
    </div>
  )
}

function Beginning({ open }: { open: { ascension: number; infinite: number } }) {
  const [creditor, setCreditor] = useState<string | null>(null)
  if (creditor) return <Table first={SCENES.bless!(creditor)} opening />
  return <Start open={open} busy={false} onBegin={(terms) => setCreditor(terms.creditor)} />
}

/** Plays the server just enough to walk the map and to see a sum change. */
function Table({ first, opening }: { first: RunView; opening: boolean }) {
  const [view, setView] = useState(first)
  const [busy, setBusy] = useState(false)
  return (
    <Desk view={view} busy={busy} opening={opening} onLeave={() => window.location.reload()} onAbandon={() => window.location.reload()} onAct={(action) => {
      setBusy(true)
      setTimeout(() => {
        setBusy(false)
        setView((was) => {
          if (action.kind === 'bless') return { ...was, phase: 'map', paper: {}, open: was.map.filter((stop) => stop.floor === 1).map((stop) => stop.id), fichas: was.fichas + (action.index === 1 ? 10_000 : 0) }
          const stop = was.map.find(({ id }) => id === action.stop)!
          return { ...was, path: [...was.path, stop.id], open: stop.to, debt: was.debt + 1500 }
        })
      }, 120)
    }} />
  )
}

function Pictures({ creditor, wide }: { creditor: string; wide: boolean }) {
  const { t } = useTranslation()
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
