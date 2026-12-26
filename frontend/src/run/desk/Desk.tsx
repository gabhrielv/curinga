/** The creditor's desk, between the fights of a run (DESIGN.md §13): the ledger with the act's map,
 * my deals as seals, the papers of each moment. It draws the server's view and only sends what I
 * decide; when a new view comes, what happened in between is told first (scenes.ts), and then the
 * page turns. */

import { gsap } from 'gsap'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RunAction, RunDeal, RunStop, RunView } from '../../net/protocol'
import { Blessing, DrawnRules } from './Blessing'
import { Cover, CreditorFace } from './Cover'
import { layoutDesk, nextStops, onStage, restOn, sealRows, stopAt, stopOf } from './geometry'
import { Ledger } from './Ledger'
import { MapPage } from './MapPage'
import { layPen, type Light, openCover, shake, shutCover, staged } from './motion'
import { BossFolder } from './papers/BossFolder'
import { Contract } from './papers/Contract'
import { Deal } from './papers/Deal'
import { Bill, EndFace, type Proof, Rubber } from './papers/Endings'
import { Event, Outcome } from './papers/Event'
import { LostFight } from './papers/LostFight'
import { Rest } from './papers/Rest'
import { Settlement } from './papers/Settlement'
import { Share } from './papers/Share'
import { Shop } from './papers/Shop'
import { RunPause } from './Pause'
import { Pen } from './Pen'
import { type Scene, scenesOf } from './scenes'
import { type Landing, Seals } from './Seals'
import { ink, ring } from './sounds'
import { StopSlip } from './StopSlip'
import { useArt, useStage } from './stage'
import { Surface } from './Surface'
import { drawnIn } from './words'

interface Props {
  view: RunView
  onAct: (action: RunAction) => void
  /** A decision is on its way to the server. */
  busy: boolean
  /** The account was just opened: the ledger opens before anything else. */
  opening?: boolean
  /** Coming back from a table: the view from before the fight, so its account is told. */
  from?: RunView
  /** Everything there was to tell of this view has been told. */
  onTold?: (view: RunView) => void
  /** A paper of the page's own, laid on the map before anything else is touched there. */
  offer?: ReactNode
  onLeave?: () => void
  onAbandon?: () => void
  /** Another run, from the closed ledger of this one. */
  onAgain?: () => void
  /** The seed of the run, told when it is over. */
  proof?: Proof
}

/** A paper I asked for, over whatever the run itself has on the desk. */
type Asked = { kind: 'stop'; stop: RunStop; from: number } | { kind: 'pause' } | { kind: 'deal'; deal: RunDeal }

/** What is being told between two views: where it began, and how far it is. */
interface Telling { page: RunView; view: RunView; fought: boolean; scenes: Scene[]; at: number }
const tell = (page: RunView, view: RunView, fought = false): Telling => ({ page, view, fought, scenes: scenesOf(page, view, fought), at: 0 })
/** The scenes that already show what the new view says. */
const TURNED = new Set<Scene['kind']>(['told', 'freed', 'collected', 'shut'])

export function Desk({ view, onAct, busy, opening = false, from, onTold, offer, onLeave, onAbandon, onAgain, proof }: Props) {
  const ready = useArt(view.creditor)
  const { stage, measured, size } = useStage()
  const pen = useRef<HTMLDivElement>(null)
  const cover = useRef<HTMLDivElement>(null)

  // the page shown stays behind the view until what happened has been told
  const [page, setPage] = useState(from ?? view)
  const [telling, setTelling] = useState(() => tell(from ?? view, view, from !== undefined))
  if (telling.view !== view) {
    const left = telling.at < telling.scenes.length
    const next = left ? tell(telling.page, view, telling.fought) : tell(page, view, from !== undefined)
    // the same view sent again (a reconnection) does not start its story over
    setTelling(left && JSON.stringify(next.scenes) === JSON.stringify(telling.scenes) ? { ...telling, view } : next)
  }
  const scene = telling.view === view ? telling.scenes[telling.at] : undefined
  if (telling.view === view && page !== view && (!scene || TURNED.has(scene.kind))) setPage(view)
  const next = () => setTelling((was) => ({ ...was, at: was.at + 1 }))

  const [closed, setClosed] = useState(opening)
  const [drawn, setDrawn] = useState(() => !opening || drawnIn(view).length === 0)
  const [asked, setAsked] = useState<Asked | null>(null)
  // a stop's paper is about where I was when I touched it
  if (asked?.kind === 'stop' && asked.from !== page.path.length) setAsked(null)
  const [landing, setLanding] = useState<Landing | null>(null)
  // a paper answered is off the desk while the server decides, and back on it if it says no
  const [sent, setSent] = useState(false)
  if (sent && !busy) setSent(false)
  const act = (action: RunAction) => { onAct(action); setSent(true) }
  /** From a paper that stays on the desk: one decision at a time. */
  const press = (action: RunAction) => { if (!busy) onAct(action) }

  const over = page.phase === 'over' && (!scene || scene.kind === 'shut')
  const layout = layoutDesk(size.width, size.height, sealRows(page).two)
  const rest = restOn(layout, page, page.path.at(-1))
  const { x, y, rotation } = rest
  const layDown = useCallback((slowly: boolean) => { if (pen.current) layPen(pen.current, { x, y, rotation }, slowly) }, [x, y, rotation])
  const laid = useRef(0)
  const lit = ready !== null
  useLayoutEffect(() => {
    if (!lit) return
    layDown(laid.current === page.path.length && page.path.length > 0)
    laid.current = page.path.length
  }, [layDown, lit, page.path.length])
  useLayoutEffect(() => {
    if (closed && lit && cover.current) void openCover(cover.current).then(() => setClosed(false))
  }, [closed, lit])

  const done = lit && !closed && telling.view === view && !scene
  useEffect(() => { if (done) onTold?.(view) }, [done, view, onTold])

  const shutting = scene?.kind === 'shut'
  const { won } = page
  useLayoutEffect(() => {
    if (!shutting || !lit) return
    const book = cover.current!, on = stage.current!
    return staged(async (step) => {
      await step.play(shutCover(book))
      ink('book')
      shake(on, 16)
      if (won) {
        ring('fanfare')
        gsap.from(book.querySelector('img'), { scale: 1.25, duration: 0.4, ease: 'back.out(2)' })
      }
      setTelling((was) => ({ ...was, at: was.at + 1 }))
    })
  }, [shutting, lit, won, stage])

  if (!ready) return <div className="desk" />

  const papers = scene ? told(scene) : closed || over || (sent && busy) ? null
    : !drawn ? <DrawnRules key="drawn" view={page} onAccept={() => setDrawn(true)} />
      : asked ? laidBy(asked) : offer && page.phase === 'map' ? offer : laidOut()
  const light: Light = scene && !papers ? lampOn(scene) : papers
    ? { x: 0, y: size.height * (asked && asked.kind !== 'pause' ? 0.22 : -0.08), scale: 1.25 }
    : lampOver()

  return (
    <Surface creditor={ready.creditor} art={ready.art} stage={measured} light={light} papers={papers} still={scene !== undefined && scene.kind !== 'walk'}>
      {!(over && !scene) && (
        <Ledger view={page} layout={layout} pen={pen} stage={stage} onWritten={() => layDown(true)} onMenu={() => setAsked({ kind: 'pause' })}>
          <MapPage view={page} layout={layout} pen={pen} walkTo={scene?.kind === 'walk' ? scene.to : null} onWalked={next}
            onPick={(stop) => setAsked({ kind: 'stop', stop, from: page.path.length })} />
          {(scene?.kind === 'paid' || scene?.kind === 'collected' || (shutting && !won)) && (
            <Rubber paid={scene.kind === 'paid'} layout={layout} onTurn={() => setPage(view)} onDone={next} />
          )}
        </Ledger>
      )}
      <Seals view={page} layout={layout} onPick={(deal) => setAsked({ kind: 'deal', deal })} landing={landing} onLanded={() => { setLanding(null); next() }} />
      {!(over && !scene) && <Pen src={ready.art.pen} at={pen} />}
      {closed && <Cover layout={layout} at={cover}><CreditorFace creditor={page.creditor} emblem={ready.art.emblem} /></Cover>}
      {over && <Cover layout={layout} at={cover}><EndFace view={page} emblem={ready.art.emblem} onAgain={onAgain} proof={proof} /></Cover>}
    </Surface>
  )

  /** The papers that tell a scene. */
  function told(scene: Scene): ReactNode {
    switch (scene.kind) {
      case 'signed': return contract(telling.page, scene.deal)
      case 'told': return <Outcome key="told" told={scene.told} onDone={next} />
      case 'account': return <Settlement key="account" view={view} before={telling.page} onDone={next} />
      case 'freed': return <Bill key="bill" view={view} onDone={next} />
      default: return null
    }
  }

  function laidBy(asked: Asked): ReactNode {
    const back = () => setAsked(null)
    if (asked.kind === 'pause') return <RunPause key="pause" view={page} onClose={back} onLeave={onLeave} onAbandon={onAbandon} />
    if (asked.kind === 'deal') {
      return <Deal key={`deal ${asked.deal.uid}`} deal={asked.deal} view={page} onBack={back} onBreak={() => { back(); act({ kind: 'break', deal: asked.deal.uid }) }} />
    }
    const { stop } = asked, Slip = stop.kind === 'boss' ? BossFolder : StopSlip
    return <Slip key={stop.id} stop={stop} view={page} onBack={back} onGo={() => { back(); act({ kind: 'go', stop: stop.id }) }} />
  }

  /** The paper that goes with the run's phase. */
  function laidOut(): ReactNode {
    const leave = () => act({ kind: 'leave' })
    switch (page.phase) {
      case 'blessing': return <Blessing key="blessing" view={page} onPick={(index) => act({ kind: 'bless', index })} />
      case 'deal': return contract(page)
      case 'shop': return <Shop key="shop" view={page} paper={page.paper} onAct={press} onLeave={leave} />
      case 'rest': return <Rest key="rest" view={page} paper={page.paper} onAct={press} onLeave={leave} />
      case 'event': return <Event key={page.paper.event} view={page} paper={page.paper} onAct={act} />
      case 'share': return <Share key="share" view={page} fichas={page.paper.fichas} onAct={act} />
      case 'lost_fight': return <LostFight key="lost" paper={page.paper} onAccept={() => act({ kind: 'accept' })} onAgain={() => act({ kind: 'again' })} />
      default: return null
    }
  }

  /** The same sheet from the first offer to the seal. */
  function contract(on: RunView, signed?: RunDeal): ReactNode {
    if (on.phase !== 'deal') return null
    return (
      <Contract key={`contract ${on.paper.offers?.join()}`} view={on} paper={on.paper} pen={ready!.art.pen} signed={signed}
        onAct={press} onRefuse={() => act({ kind: 'decline' })}
        onSealed={(rect) => { setPage(view); setLanding({ uid: signed!.uid, from: rect }) }} />
    )
  }

  /** The lamp follows the stops I can go to. */
  function lampOver(): Light {
    const at = [...nextStops(page)].flatMap((id) => { const stop = stopOf(page, id); return stop ? [onStage(layout, stopAt(layout.map, stop))] : [] })
    const mean = (axis: 0 | 1) => at.reduce((sum, point) => sum + point[axis], 0) / Math.max(1, at.length)
    return { x: (mean(0) - size.width / 2) * 0.55, y: Math.min(size.height * 0.7, mean(1) - 70) - size.height / 2, scale: 1 }
  }

  /** And what the creditor's stamp comes down on. */
  function lampOn(scene: Scene): Light {
    if (scene.kind === 'paid') return { x: 0, y: size.height * -0.26, scale: 1.1 }
    if (scene.kind === 'collected') return { x: 0, y: size.height * -0.1, scale: 0.86 }
    return scene.kind === 'shut' ? { x: 0, y: size.height * -0.08, scale: 1.3 } : lampOver()
  }
}
