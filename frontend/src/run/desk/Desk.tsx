/** The creditor's desk, between the fights of a run (DESIGN.md §13): the ledger with the act's map,
 * my deals as seals, the papers of each moment. It draws the server's view and only sends what I
 * decide; when a new view comes, the pen walks there first and then the page turns. */

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { RunAction, RunStop, RunView } from '../../net/protocol'
import { Blessing, DrawnRules } from './Blessing'
import { Cover, CreditorFace } from './Cover'
import { layoutDesk, nextStops, onStage, restOn, sealRows, stopAt, stopOf } from './geometry'
import { Ledger } from './Ledger'
import { MapPage } from './MapPage'
import { layPen, type Light, openCover } from './motion'
import { MyDeals, RunPause } from './Pause'
import { Pen } from './Pen'
import { Seals } from './Seals'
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
  onLeave?: () => void
  onAbandon?: () => void
}

/** A paper I asked for, over whatever the run itself has on the desk. */
type Asked = { kind: 'stop'; stop: RunStop } | { kind: 'pause' } | { kind: 'deals' }

/** The stop a new view has me walking to, from the page now open. */
function stepTo(page: RunView, view: RunView): string | null {
  const to = view.path.at(-1)
  return view.act === page.act && view.path.length > page.path.length && to !== undefined ? to : null
}

export function Desk({ view, onAct, busy, opening = false, onLeave, onAbandon }: Props) {
  const ready = useArt(view.creditor)
  const { stage, measured, size } = useStage()
  const pen = useRef<HTMLDivElement>(null)
  const cover = useRef<HTMLDivElement>(null)

  // the page shown stays behind the view until the pen has walked to it
  const [page, setPage] = useState(view)
  const walkTo = stepTo(page, view)
  if (page !== view && walkTo === null) setPage(view)

  const [closed, setClosed] = useState(opening)
  const [drawn, setDrawn] = useState(() => !opening || drawnIn(view).length === 0)
  const [asked, setAsked] = useState<Asked | null>(null)
  // a paper answered is off the desk while the server decides, and back on it if it says no
  const [sent, setSent] = useState(false)
  if (sent && !busy) setSent(false)
  const act = (action: RunAction) => { onAct(action); setSent(true) }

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

  if (!ready) return <div className="desk" />

  const papers = closed || walkTo !== null || (sent && busy) ? null
    : !drawn ? <DrawnRules key="drawn" view={page} onAccept={() => setDrawn(true)} />
      : asked?.kind === 'stop' ? (
        <StopSlip key={asked.stop.id} stop={asked.stop} view={page} onBack={() => setAsked(null)}
          onGo={() => { setAsked(null); act({ kind: 'go', stop: asked.stop.id }) }} />
      ) : asked?.kind === 'pause' ? (
        <RunPause key="pause" view={page} onClose={() => setAsked(null)} onLeave={onLeave} onAbandon={onAbandon} />
      ) : asked?.kind === 'deals' ? <MyDeals key="deals" view={page} onBack={() => setAsked(null)} />
        : page.phase === 'blessing' ? <Blessing key="blessing" view={page} onPick={(index) => act({ kind: 'bless', index })} /> : null

  const light: Light = papers
    ? { x: 0, y: size.height * (asked?.kind === 'stop' ? 0.22 : -0.08), scale: 1.25 }
    : lampOver()

  /** The lamp follows the stops I can go to. */
  function lampOver(): Light {
    const at = [...nextStops(page)].flatMap((id) => { const stop = stopOf(page, id); return stop ? [onStage(layout, stopAt(layout.map, stop))] : [] })
    const mean = (axis: 0 | 1) => at.reduce((sum, point) => sum + point[axis], 0) / Math.max(1, at.length)
    return { x: (mean(0) - size.width / 2) * 0.55, y: Math.min(size.height * 0.7, mean(1) - 70) - size.height / 2, scale: 1 }
  }

  return (
    <Surface creditor={ready.creditor} art={ready.art} stage={measured} light={light} papers={papers}>
      <Ledger view={page} layout={layout} pen={pen} stage={stage} onWritten={() => layDown(true)} onMenu={() => setAsked({ kind: 'pause' })}>
        <MapPage view={page} layout={layout} pen={pen} walkTo={walkTo} onWalked={() => setPage(view)}
          onPick={(stop) => setAsked({ kind: 'stop', stop })} />
      </Ledger>
      <Seals view={page} layout={layout} onPick={() => setAsked({ kind: 'deals' })} />
      <Pen src={ready.art.pen} at={pen} />
      {closed && <Cover layout={layout} at={cover}><CreditorFace creditor={page.creditor} emblem={ready.art.emblem} /></Cover>}
    </Surface>
  )
}
