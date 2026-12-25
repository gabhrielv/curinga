import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import type { RunStop, RunView } from '../../net/protocol'
import { stopOf as pictureOf } from '../art'
import { gateFrom, type Layout, nextStops, onStage, type Point, reachable, restOn, stopAt, stopOf, wayOf } from './geometry'
import { walk } from './motion'
import { useWords } from './words'

type State = 'open' | 'here' | 'done' | 'ahead' | 'off'
const FLOORS = 9
const picture = (stop: RunStop) => pictureOf(stop.game ?? stop.kind)

interface Props {
  view: RunView
  layout: Layout
  pen: RefObject<HTMLDivElement | null>
  /** The stop I am walking to: the way is inked, then `onWalked`. */
  walkTo: string | null
  onWalked: () => void
  onPick: (stop: RunStop) => void
}

/** The act's map on the ledger's page: ink prints of what is there, joined by dotted ways. */
export function MapPage({ view, layout, pen, walkTo, onWalked, onPick }: Props) {
  const { t, stopName } = useWords()
  const { map } = layout
  const here = view.path.at(-1)
  const next = nextStops(view), can = reachable(view), been = new Set(view.path)
  const at = (stop: RunStop) => stopAt(map, stop)
  const stateOf = (id: string): State =>
    id === here ? 'here' : been.has(id) ? 'done' : next.has(id) ? 'open' : can.has(id) ? 'ahead' : 'off'
  const label = (stop: RunStop) => {
    const where = stop.kind === 'boss' ? t('run.desk.stop.atTop') : t('run.desk.stop.atFloor', { floor: stop.floor })
    const how = stop.id === here ? 'here' : view.lost.includes(stop.id) ? 'lost' : been.has(stop.id) ? 'done' : view.open.includes(stop.id) ? 'open' : null
    return [stopName(stop), where, how && t(`run.desk.stop.${how}`)].filter(Boolean).join(', ')
  }

  const lineTo = (from: RunStop, to: RunStop, cut: number) => {
    const a = at(from)
    return to.kind === 'boss' ? wayOf(a, gateFrom(map, a), cut, 0) : wayOf(a, at(to), cut)
  }
  const ways = view.map.flatMap((from) => from.to.map((id) => {
    const to = stopOf(view, id)!
    if (been.has(from.id) && been.has(id)) return null
    const go = from.id === here && next.has(id), on = (from.id === here || can.has(from.id)) && can.has(id)
    return <path key={`${from.id} ${id}`} className={`desk-way${go ? ' go' : on ? '' : ' off'}`} d={lineTo(from, to, 20)} />
  }))
  const trail = view.path.slice(1).map((id, i) => (
    <path key={id} className="desk-trail" d={lineTo(stopOf(view, view.path[i])!, stopOf(view, id)!, 15)} />
  ))

  // the walk: the way is inked behind the nib, and then the page turns
  const inked = useRef<SVGPathElement>(null)
  const walked = useRef(onWalked)
  useLayoutEffect(() => { walked.current = onWalked })
  const target = walkTo === null ? undefined : stopOf(view, walkTo)
  const from = stopOf(view, here)
  useEffect(() => {
    if (walkTo === null || !pen.current) return
    let on = true
    const corner: Point = onStage(layout, [0, 0])
    void walk(pen.current, restOn(layout, view, walkTo), inked.current, corner).then(() => { if (on) walked.current() })
    return () => { on = false }
    // only a new stop to walk to starts a walk
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walkTo])

  return (
    <div className="desk-map" style={{ top: map.top, height: map.height }}>
      <svg aria-hidden="true">
        {ways}{trail}
        {from && target && <path ref={inked} className="desk-trail" d={lineTo(from, target, 15)} />}
      </svg>
      <ol aria-label={t('run.desk.map', { act: view.act })}>
        {Array.from({ length: FLOORS }, (_, i) => i + 1).map((floor) => (
          <li key={floor} aria-label={floor === FLOORS ? t('run.desk.top') : t('run.desk.floor', { floor })}>
            {view.map.filter((stop) => stop.floor === floor).map((stop) => {
              const [x, y] = at(stop), state = stateOf(stop.id), lost = view.lost.includes(stop.id)
              return (
                <button key={stop.id} type="button" className="desk-stop" data-stop={stop.id} data-kind={stop.kind} data-state={state}
                  style={{ left: x, top: y, '--figure': `url(${picture(stop)})` } as React.CSSProperties}
                  aria-label={label(stop)} onClick={() => onPick(stop)}>
                  {stop.kind === 'elite' && <span className="desk-crown" />}
                  <i />
                  {stop.kind === 'boss' && <span className="desk-boss">{t(`run.bosses.${view.boss.id}.name`)}</span>}
                  {state === 'done' && <Mark lost={lost} />}
                </button>
              )
            })}
          </li>
        ))}
      </ol>
    </div>
  )
}

const Mark = ({ lost }: { lost: boolean }) => (
  <svg className={`desk-mark${lost ? ' lost' : ''}`} viewBox="0 0 34 30" aria-hidden="true">
    <path d={lost ? 'M8 7l17 17M25 6L9 25' : 'M6 16l8 8L29 5'} />
  </svg>
)
