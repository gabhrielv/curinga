/** A development page (/dev/run, dev builds only): the run's desk on the server's views from the
 * fixtures (backend/scripts/run_view_fixtures.py), to look at it without playing up to there.
 *   ?scene=start | start-level | start-infinite | bless | drawn | map | worry | art
 *          | <a moment of a real run> (see `TOLD`) | <a paper of its own> (see `PAPERS`)
 *   ?c=<creditor>   whose desk (default casa)
 *   ?floors=<n>     map only: how far up I am (default 4)
 *   ?wide           art only: the computer's desk, with the ledger open */

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RunAction, RunView } from '../../net/protocol'
import { type Art, blobOf, inkOf, loadArt, type Rarity, sealOf } from '../art'
import { CREDITORS } from '../creditors'
import { Desk } from '../desk/Desk'
import { Start } from '../desk/Start'
import fixtures from './fixtures.json'
import { Played } from './Played'
import { type Story, story, views } from './stories'

const { catalog } = fixtures
const map = views.map!
/** The first `floors` stops of some way up the map. */
const wayUp = (floors: number) => {
  const path: string[] = []
  for (let next = ['1-2']; path.length < floors; next = map.map.find((stop) => stop.id === path.at(-1))!.to) path.push(next.at(-1)!)
  return path
}
const mine = (count: number) => catalog.benefits.slice(0, count).map(({ id }, i) => ({
  uid: i + 1, benefit: id, price: i % 3 ? catalog.prices[i]! : null, style: [null, 'cash', 'clean', 'guarantor'][i % 4]!, bought: false, off: i === 4, break_cost: 0,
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

/** Papers with more on them than a recorded moment has. */
const shelf = (id: string, cost: number, less: number | null, sold = false) => ({ benefit: id, cost, less, sold })
const buys: RunAction[] = [{ kind: 'buy', index: 0 }, { kind: 'buy', index: 2 }]
const PAPERS: Record<string, Scene> = {
  shop: (c) => ({ ...climbed(c, 4, 3), phase: 'shop', debt: 14_300, fichas: 13_600, pay_max: 13_000, legal: [...buys, { kind: 'strip', deal: 2 }],
    paper: { stock: [shelf('tip', 8000, 3000), shelf('good_bed', 8000, null, true), shelf('late_night', 12_000, 7000)], strip_cost: 5000, stripped: false } }) as RunView,
  buying: (c) => ({ ...climbed(c, 4, 2), phase: 'deal', debt: 14_300, fichas: 9600, legal: [{ kind: 'price', index: 0 }, { kind: 'price', index: 1 }, { kind: 'decline' }],
    paper: { offers: ['late_night'], benefit: 'late_night', prices: ['card_1_dearer', 'loss_1500'], price: null, free: false, cost: 12_000, less: 7000, debt: 0, gives: null } }) as RunView,
  rest: (c) => ({ ...climbed(c, 7, 3), phase: 'rest', debt: 21_000, fichas: 11_300, pay_max: 11_000,
    legal: [{ kind: 'soothe' }, { kind: 'style', deal: 1, style: 'cash' }, { kind: 'style', deal: 1, style: 'guarantor' }],
    paper: { used: false, soothe: 10_000, styles: [{ style: 'cash', cost: 8000 }, { style: 'guarantor', cost: 10_000 }, { style: 'aside', cost: 12_000 }] } }) as RunView,
  event: (c) => ({ ...climbed(c, 3, 3), phase: 'event', debt: 0, fichas: 9000, legal: [{ kind: 'choose', index: 1, deal: 2 }, { kind: 'choose', index: 2 }],
    paper: { event: 'fountain', choices: [{ id: 'drink', fichas: 0, debt: -4000 }, { id: 'wash', fichas: 0, debt: 3000 }, { id: 'leave', fichas: 0, debt: 0 }] } }) as RunView,
  peddler: (c) => ({ ...climbed(c, 3, 1), phase: 'event', fichas: 9000, legal: [{ kind: 'choose', index: 0 }, { kind: 'choose', index: 1 }],
    paper: { event: 'peddler', benefit: 'late_night', cost: 6000, choices: [{ id: 'buy', fichas: 0, debt: 0 }, { id: 'leave', fichas: 0, debt: 0 }] } }) as RunView,
  teller: (c) => ({ ...climbed(c, 3, 1), phase: 'event', legal: [{ kind: 'choose', index: 0 }, { kind: 'choose', index: 1 }],
    paper: { event: 'wandering_teller', boss: { id: 'landlady', game: 'blackjack' }, choices: [{ id: 'swap', fichas: 0, debt: 0 }, { id: 'leave', fichas: 0, debt: 0 }] } }) as RunView,
  boss: (c) => { const view = climbed(c, 8, 4); return { ...view, debt: 23_500, map: view.map.map((stop) => (stop.id === 'boss' ? { ...stop, asks: 5 } : stop)) } as RunView },
  share: (c) => ({ ...climbed(c, 8, 4), phase: 'share', debt: 0, paper: { fichas: 15_000 }, legal: [{ kind: 'share', index: 0 }, { kind: 'share', index: 1 }] }) as RunView,
  lost: (c) => ({ ...climbed(c, 5, 4), phase: 'lost_fight', debt: 12_000, paper: { debt: 27_000, over: false }, legal: [{ kind: 'accept' }, { kind: 'again' }] }) as RunView,
}
const TOLD = Object.keys(fixtures.stories)

export function DevRun() {
  const params = new URLSearchParams(window.location.search)
  const creditor = params.get('c') ?? 'casa', scene = params.get('scene') ?? 'map'
  if (scene === 'art') return <Pictures creditor={creditor} wide={params.has('wide')} />
  return (
    <div className="h-dvh">
      {scene.startsWith('start') ? <Beginning open={{ ascension: scene === 'start' ? 0 : scene === 'start-level' ? 3 : 10, infinite: scene === 'start-infinite' ? 2 : 0 }} />
        : TOLD.includes(scene) ? <Played views={story(scene as Story).map((view) => ({ ...view, ...(params.has('c') ? { creditor } : {}) }))} delay={120} onAgain={() => window.location.reload()} />
        : PAPERS[scene] ? <Played views={[PAPERS[scene](creditor)]} delay={120} />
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
